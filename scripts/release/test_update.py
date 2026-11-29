import base64
import json
import io
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import update


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name)
        self.binary = self.home / ".local/share/jobmutt-release/JobMutt"
        self.tauri = Path("node_modules/.bin/tauri").resolve()
        self.key = self.home / "test-only"
        subprocess.run([self.tauri, "signer", "generate", "--ci", "-w", self.key], check=True, capture_output=True)
        pubkey = base64.b64decode(self.key.with_suffix(".pub").read_bytes()).decode().splitlines()[1]
        for ctx in [patch.object(update, "PUBLIC_KEY", pubkey), patch.dict(os.environ, {"HOME": str(self.home)}),
                    patch.object(update, "download", self.github)]:
            ctx.start()
            self.addCleanup(ctx.stop)

    def release(self, version):
        self.number = version
        asset = self.home / update.ASSET
        asset.write_bytes(f'#!/bin/sh\nread line; echo "finished {version}"; exit 0\n\0jobmutt-release-v1:{version}:{"a"*40}\n'.encode())
        subprocess.run([self.tauri, "signer", "sign", "-f", self.key, "--app-version", version, asset],
                       check=True, capture_output=True, env={**os.environ, "TAURI_SIGNING_PRIVATE_KEY_PASSWORD": ""})
        self.sig = asset.with_suffix(".sig").read_text()

    def github(self, url, path, limit):
        pattern = path.name
        tag = f"v{self.number}"
        if pattern == "latest.json":
            self.assertEqual(url, update.CHANNEL + "/latest/download/latest.json")
            path.write_text(json.dumps({"version": self.number, "platforms": {update.PLATFORM: {
                "signature": self.sig, "url": f"https://github.com/{update.REPO}/releases/download/{tag}/{update.ASSET}"}}}))
        else:
            self.assertEqual(url, f"{update.CHANNEL}/download/{tag}/{update.ASSET}")
            self.assertEqual(pattern, update.ASSET)
            shutil.copyfile(self.home / pattern, path)

    def test_install_check_update_without_interrupting_work(self):
        self.release("0.2.0")
        update.update("install", True)
        old = self.binary.stat()
        update.update("update", False)
        self.assertEqual(self.binary.stat().st_ino, old.st_ino)
        cli = self.binary.with_name("jobmutt")
        with subprocess.Popen([cli], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as job:
            self.release("0.2.1")
            update.update("check", False)
            self.assertEqual(self.binary.stat().st_ino, old.st_ino)
            update.update("update", False)
            self.assertEqual(job.communicate(b"done\n", timeout=5)[0], b"finished 0.2.0\n")
        self.assertEqual(update.installed_version(cli), "0.2.1")
        self.release("0.1.99")
        update.update("update", False)
        self.assertEqual(update.installed_version(cli), "0.2.1")

    def test_reject_tamper_replay_and_offline(self):
        self.release("0.2.0")
        update.update("install", True)
        self.number = "0.2.1"
        with self.assertRaisesRegex(ValueError, "signed file name or version"):
            update.update("update", False)
        (self.home / update.ASSET).write_bytes(b"damaged")
        with self.assertRaises(subprocess.CalledProcessError):
            update.update("update", False)
        with patch.object(update, "download", side_effect=OSError("offline")), self.assertRaises(OSError):
            update.update("update", False)
        self.assertEqual(update.installed_version(self.binary), "0.2.0")

    def test_explicit_bootstrap_migrates_only_the_known_legacy_timer(self):
        self.release("0.2.1")
        units = self.home / ".config/systemd/user"
        units.mkdir(parents=True)
        service = units / "jobmutt-update.service"
        service.write_text(update.SERVICE.replace("/usr/bin/python3 -I %h/.local/share/jobmutt-release/update.py update",
                                                 "%h/.local/share/jobmutt-release/JobMutt --update"))
        real_run = update.run
        def calls(*args, **kw):
            self.assertIn(args[0], ("minisign", "systemctl"))
            return b"" if args[0] == "systemctl" else real_run(*args, **kw)
        with patch.dict(os.environ, XDG_CONFIG_HOME=str(self.home / ".config")), patch.object(update, "run", calls):
            update.update("install", False)
        self.assertEqual(service.read_text(), update.SERVICE)
        self.assertIn("/usr/bin/python3 -I", service.read_text())
        self.assertEqual((self.binary.parent / "update.py").read_bytes(), Path(update.__file__).read_bytes())

class TransportTest(unittest.TestCase):
    def test_anonymous_transport_rejects_untrusted_redirects_and_oversize(self):
        redirect = update.GitHubRedirect()
        for url in ("http://github.com/release", "https://example.com/release", "https://github.com:444/release"):
            with self.assertRaises(ValueError):
                redirect.redirect_request(None, None, 302, "", {}, url)
        with tempfile.TemporaryDirectory() as tmp, patch.object(update.urllib.request, "build_opener") as opener:
            opener.return_value.open.return_value = io.BytesIO(b"too big")
            with self.assertRaisesRegex(ValueError, "size limit"):
                update.download(update.CHANNEL + "/latest/download/latest.json", Path(tmp) / "oversize", 2)
            request = opener.return_value.open.call_args.args[0]
            self.assertNotIn("Authorization", request.headers)


if __name__ == "__main__":
    unittest.main()

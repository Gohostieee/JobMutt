import base64
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import maintainer
import sandbox
import update


class PublisherTest(unittest.TestCase):
    def test_poll_main_sign_once_fail_closed(self):
        repo = Path(__file__).resolve().parents[2]
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            origin = home / "upstream.git"
            update.run("git", "init", "--quiet", "--bare", "--initial-branch=main", origin)
            update.run("git", "--git-dir", origin, "fetch", "--quiet", repo, "HEAD:refs/heads/main")
            sha = update.run("git", "--git-dir", origin, "rev-parse", "main").decode().strip()
            key = home / ".tauri/jobmutt-release/updater.key"
            key.parent.mkdir(parents=True)
            update.run("minisign", "-G", "-W", "-s", home / "secret", "-p", home / "public")
            key.write_bytes(base64.b64encode((home / "secret").read_bytes()))
            key.chmod(0o600)
            pubkey = (home / "public").read_text().splitlines()[1]
            latest = {"tagName": "v0.2.0", "targetCommitish": "bootstrap"}

            def candidate(bare, head, number, output):
                self.assertEqual(update.run("git", "--git-dir", bare, "rev-parse", "main").decode().strip(), head)
                (output / update.ASSET).write_bytes(b"fixture payload, never execute")

            def pretend_github(output, number, head):
                update.verify(output / update.ASSET, (output / (update.ASSET + ".sig")).read_text(), number)
                self.assertEqual(head, sha)
                latest.update(tagName="v" + number, targetCommitish=head)

            with patch.dict(os.environ, HOME=str(home)), patch.object(maintainer, "REMOTE", str(origin)), \
                    patch.object(update, "PUBLIC_KEY", pubkey), patch.object(maintainer, "main_head", return_value=sha) as head, \
                    patch.object(maintainer, "gh", side_effect=lambda *a: json.dumps(latest).encode()), \
                    patch.object(maintainer, "publish", side_effect=pretend_github) as promoted:
                with patch.object(maintainer, "build", side_effect=ValueError("test failure")), self.assertRaises(ValueError):
                    maintainer.release_main()
                self.assertEqual(latest["tagName"], "v0.2.0")
                with patch.object(maintainer, "build", side_effect=candidate) as build:
                    head.side_effect = [OSError("offline")]
                    with self.assertRaises(OSError):
                        maintainer.release_main()
                    self.assertEqual(latest["tagName"], "v0.2.0")
                    build.assert_not_called()
                    head.side_effect = [sha, "f" * 40]
                    maintainer.release_main()
                    promoted.assert_not_called()
                    head.side_effect = None
                    promoted.side_effect = OSError("upload interrupted")
                    with self.assertRaises(OSError):
                        maintainer.release_main()
                    self.assertEqual(latest["tagName"], "v0.2.0")
                    promoted.reset_mock()
                    promoted.side_effect = pretend_github
                    maintainer.release_main()
                    maintainer.release_main()
                    self.assertEqual(build.call_count, 2)
                    promoted.assert_called_once()

    def test_build_namespace(self):
        with tempfile.TemporaryDirectory() as work, tempfile.NamedTemporaryFile() as private, \
                patch.dict(os.environ, GH_TOKEN="fixture-only", SSH_AUTH_SOCK=private.name):
            sandbox.sandbox(Path(work), {}, ["/bin/sh", "-ec", '''
                test ! -e "$1" && test ! -e /run/user && test ! -e /root
                test -z "${GH_TOKEN:-}${SSH_AUTH_SOCK:-}${DBUS_SESSION_BUS_ADDRESS:-}${DISPLAY:-}"
                test "$(ls /home)" = build && test -z "$(ip route)"
            ''', "probe", private.name])

    def test_units_opt_in_and_do_not_replace(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, HOME=tmp, XDG_CONFIG_HOME=f"{tmp}/.config"), \
                patch.object(maintainer, "run") as systemctl:
            maintainer.install()
            systemctl.assert_called_once_with("systemctl", "--user", "daemon-reload")
            units = Path(tmp) / ".config/systemd/user"
            self.assertFalse((units / "timers.target.wants").exists())
            self.assertIn("Persistent=true", (units / "jobmutt-publish.timer").read_text())
            service = units / "jobmutt-publish.service"
            self.assertIn("maintainer.py publish", service.read_text())
            key = Path(tmp) / ".tauri/jobmutt-release/updater.key"
            key.parent.mkdir(parents=True)
            key.touch(mode=0o600)
            with patch.object(sandbox, "tools"), patch.object(subprocess, "run") as ctl:
                for action in ("enable", "status", "disable"):
                    maintainer.timer(action)
                self.assertEqual([c.args[0][2:] for c in ctl.call_args_list], [
                    ["enable", "--now", "jobmutt-publish.timer"], ["list-timers", "--all", "jobmutt-publish.timer"],
                    ["disable", "--now", "jobmutt-publish.timer"]])
            service.write_text("user-owned")
            with self.assertRaises(ValueError):
                maintainer.install()
            self.assertEqual(service.read_text(), "user-owned")


if __name__ == "__main__":
    unittest.main()

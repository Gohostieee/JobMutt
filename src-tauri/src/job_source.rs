use reqwest::{blocking::Client, redirect::Policy, Url};
use scraper::{Html, Selector};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    io::Read,
    net::{IpAddr, SocketAddr, ToSocketAddrs},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::{Duration, Instant},
};

pub const MAX_SOURCE_CHARS: usize = 200_000;
const MAX_BODY_BYTES: usize = 5 * 1024 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub id: String,
    #[serde(default)]
    pub content_hash: String,
    pub kind: String,
    pub url: String,
    pub final_url: String,
    pub captured_at: String,
    pub text: String,
    pub warnings: Vec<String>,
    #[serde(default)]
    pub canonical_url: Option<String>,
    #[serde(default)]
    pub posting_identity: Option<PostingIdentity>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PostingIdentity {
    pub company: String,
    pub identifier: String,
}
impl Source {
    pub fn pasted(url: &str, text: &str) -> Result<Self, String> {
        let url = posting_url(url)?;
        let text = text.trim();
        if text.chars().count() < 40 || text.chars().count() > MAX_SOURCE_CHARS {
            return Err("Supply between 40 and 200,000 characters of posting text.".into());
        }
        Ok(Self::capture(
            "paste",
            url.as_str(),
            url.as_str(),
            text.to_owned(),
            vec!["Source text supplied by the user; the linked webpage was not retrieved.".into()],
        ))
    }
    fn capture(
        kind: &str,
        url: &str,
        final_url: &str,
        text: String,
        warnings: Vec<String>,
    ) -> Self {
        let mut source = Self {
            id: String::new(),
            content_hash: format!("sha256:{:x}", Sha256::digest(text.as_bytes())),
            kind: kind.into(),
            url: url.into(),
            final_url: final_url.into(),
            captured_at: chrono::Utc::now().to_rfc3339(),
            text,
            warnings,
            canonical_url: None,
            posting_identity: None,
        };
        source.id = source.snapshot_id();
        source
    }
    fn snapshot_id(&self) -> String {
        format!(
            "sha256:{:x}",
            Sha256::digest(
                serde_json::to_vec(&(
                    &self.kind,
                    &self.url,
                    &self.final_url,
                    &self.captured_at,
                    &self.content_hash,
                    &self.canonical_url,
                    &self.posting_identity
                ))
                .unwrap()
            )
        )
    }
    pub(crate) fn valid_identity(&self) -> bool {
        let hash = format!("sha256:{:x}", Sha256::digest(self.text.as_bytes()));
        if self.content_hash.is_empty() {
            self.id == hash && self.canonical_url.is_none() && self.posting_identity.is_none()
        } else {
            self.content_hash == hash && self.id == self.snapshot_id()
        }
    }
}
pub trait SourceProvider: Send + Sync {
    fn fetch(&self, url: &str, cancelled: &AtomicBool) -> Result<Source, String>;
}
pub struct NativeSource;

pub fn posting_url(input: &str) -> Result<Url, String> {
    let mut url =
        Url::parse(input.trim()).map_err(|_| "Enter a complete public job posting URL.")?;
    if !["https", "http"].contains(&url.scheme())
        || !url.username().is_empty()
        || url.password().is_some()
        || url.host_str().is_none()
        || ![80, 443].contains(&url.port_or_known_default().unwrap_or(0))
    {
        return Err(
            "Use a public HTTP or HTTPS job URL without credentials or custom ports.".into(),
        );
    }
    let host = url.host_str().unwrap().trim_matches(['[', ']']);
    if host.eq_ignore_ascii_case("localhost")
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.parse::<IpAddr>().is_ok_and(|ip| !public_ip(ip))
    {
        return Err("Local and private network URLs are not job posting sources.".into());
    }
    url.set_fragment(None);
    Ok(url)
}

fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let [a, b, c, _] = ip.octets();
            !(ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_broadcast()
                || ip.is_documentation()
                || ip.is_multicast()
                || a == 0
                || a >= 240
                || (a == 100 && (64..=127).contains(&b))
                || (a == 192 && b == 0 && c == 0)
                || (a == 192 && b == 88 && c == 99)
                || (a == 198 && (b == 18 || b == 19)))
        }
        IpAddr::V6(ip) => {
            // Only ordinary global unicast. Exclude mapped, transition and special-purpose blocks.
            let s = ip.segments();
            s[0] & 0xe000 == 0x2000
                && !(s[0] == 0x2001 && (s[1] < 0x200 || s[1] == 0xdb8))
                && s[0] != 0x2002
                && !(s[0] == 0x3fff && s[1] <= 0x0fff)
        }
    }
}
fn cancelled(cancel: &AtomicBool) -> Result<(), String> {
    if cancel.load(Ordering::SeqCst) {
        Err("The import was cancelled.".into())
    } else {
        Ok(())
    }
}
fn resolve(url: &Url, deadline: Instant, cancel: &AtomicBool) -> Result<Vec<SocketAddr>, String> {
    let host = url
        .host_str()
        .ok_or("The source has no host.")?
        .trim_matches(['[', ']'])
        .to_owned();
    let port = url.port_or_known_default().unwrap_or(443);
    let (tx, rx) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        let result = (host.as_str(), port)
            .to_socket_addrs()
            .map(|items| items.collect::<Vec<_>>());
        let _ = tx.send(result);
    });
    loop {
        cancelled(cancel)?;
        if Instant::now() >= deadline {
            return Err("The posting address took too long to resolve.".into());
        }
        match rx.recv_timeout(Duration::from_millis(100)) {
            Ok(Ok(addresses))
                if !addresses.is_empty()
                    && addresses.iter().all(|address| public_ip(address.ip())) =>
            {
                return Ok(addresses)
            }
            Ok(Ok(_)) => {
                return Err(
                    "The posting resolves to a local, reserved, or private network destination."
                        .into(),
                )
            }
            Ok(Err(_)) | Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err("The posting address could not be resolved.".into())
            }
            Err(mpsc::RecvTimeoutError::Timeout) => (),
        }
    }
}
impl SourceProvider for NativeSource {
    fn fetch(&self, input: &str, cancel: &AtomicBool) -> Result<Source, String> {
        let original = posting_url(input)?;
        let mut url = original.clone();
        let deadline = Instant::now() + Duration::from_secs(30);
        let mut redirects = 0;
        let mut retries = 0;
        loop {
            cancelled(cancel)?;
            let addresses = resolve(&url, deadline, cancel)?;
            let remaining = deadline
                .checked_duration_since(Instant::now())
                .ok_or("The posting fetch timed out. You can paste its text instead.")?;
            let client = Client::builder()
                .no_proxy()
                .redirect(Policy::none())
                .timeout(remaining)
                .connect_timeout(Duration::from_secs(5))
                .resolve_to_addrs(url.host_str().unwrap().trim_matches(['[', ']']), &addresses)
                .user_agent("JobMutt/0.1 (user-requested job posting import)")
                .build()
                .map_err(|_| "The native HTTP client could not start.")?;
            let response = client
                .get(url.clone())
                .header("Accept", "text/html,application/xhtml+xml")
                .send();
            cancelled(cancel)?;
            let mut response = match response {
                Ok(response) => response,
                Err(_) if retries < 1 && Instant::now() < deadline => {
                    retries += 1;
                    continue;
                }
                Err(_) => return Err(
                    "Could not retrieve the posting. Check the link or paste the job description."
                        .into(),
                ),
            };
            let status = response.status();
            if status.is_redirection() {
                if redirects >= 5 {
                    return Err("The posting redirected too many times.".into());
                }
                let location = response
                    .headers()
                    .get("location")
                    .and_then(|v| v.to_str().ok())
                    .ok_or("The posting returned an invalid redirect.")?;
                url = posting_url(
                    url.join(location)
                        .map_err(|_| "The posting redirect is invalid.")?
                        .as_str(),
                )?;
                redirects += 1;
                continue;
            }
            if (status.as_u16() == 429 || status.is_server_error()) && retries < 1 {
                retries += 1;
                for _ in 0..5 {
                    cancelled(cancel)?;
                    std::thread::sleep(Duration::from_millis(100));
                }
                continue;
            }
            if !status.is_success() {
                return Err(format!("The posting returned HTTP {}. It may be blocked, removed, or require sign-in. Paste its description to continue.", status.as_u16()));
            }
            let content_type = response
                .headers()
                .get("content-type")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("");
            if !content_type.contains("text/html")
                && !content_type.contains("application/xhtml+xml")
            {
                return Err("This link did not return a supported HTML posting. Paste the description instead.".into());
            }
            let mut bytes = Vec::new();
            let mut buffer = [0_u8; 16 * 1024];
            loop {
                cancelled(cancel)?;
                if Instant::now() >= deadline {
                    return Err("The posting fetch timed out.".into());
                }
                let count = response
                    .read(&mut buffer)
                    .map_err(|_| "The posting download was interrupted.")?;
                if count == 0 {
                    break;
                }
                if bytes.len() + count > MAX_BODY_BYTES {
                    return Err("The decoded posting is larger than the five-MiB import limit. Paste the relevant description instead.".into());
                }
                bytes.extend_from_slice(&buffer[..count]);
            }
            let html = String::from_utf8(bytes).map_err(|_| {
                "This posting uses an unsupported text encoding. Paste its description instead."
            })?;
            return Source::from_html(original.as_str(), url.as_str(), &html);
        }
    }
}

impl Source {
    /// Parses the captured response at the source boundary; does not execute code or fetch linked resources.
    pub fn from_html(url: &str, final_url: &str, html: &str) -> Result<Self, String> {
        posting_url(url)?;
        posting_url(final_url)?;
        if html.len() > MAX_BODY_BYTES {
            return Err("The posting exceeds the capture limit.".into());
        }
        let doc = Html::parse_document(html);
        let mut nodes = Vec::new();
        let selector = Selector::parse("script[type='application/ld+json']").unwrap();
        for (index, script) in doc.select(&selector).take(30).enumerate() {
            if let Ok(value) = serde_json::from_str::<Value>(&script.inner_html()) {
                collect_postings(&value, &format!("/jsonld/{index}"), 0, &mut nodes);
            }
        }
        if nodes.len() > 1 {
            let identities: std::collections::BTreeSet<_> = nodes
                .iter()
                .map(|(_, node)| {
                    format!(
                        "{}|{}|{}",
                        node["title"], node["hiringOrganization"]["name"], node["identifier"]
                    )
                })
                .collect();
            if identities.len() > 1 {
                return Err("This page contains several job postings. Use the individual posting link or paste the chosen description.".into());
            }
            nodes.truncate(1);
        }
        let mut lines = Vec::new();
        for (pointer, node) in &nodes {
            lines.push(format!(
                "[JobPosting {pointer}]\n{}",
                serde_json::to_string_pretty(node).unwrap()
            ));
            if let Some(description) = node["description"].as_str() {
                lines.push(format!(
                    "[Structured description]\n{}",
                    Html::parse_fragment(description)
                        .root_element()
                        .text()
                        .collect::<Vec<_>>()
                        .join(" ")
                ));
            }
        }
        let selector = Selector::parse("h1,h2,h3,h4,p,li,dt,dd,td").unwrap();
        for (index, element) in doc.select(&selector).take(5000).enumerate() {
            if element
                .ancestors()
                .filter_map(scraper::ElementRef::wrap)
                .any(|ancestor| {
                    [
                        "script", "style", "noscript", "nav", "header", "footer", "form",
                    ]
                    .contains(&ancestor.value().name())
                })
            {
                continue;
            }
            let text = element
                .text()
                .collect::<Vec<_>>()
                .join(" ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            if !text.is_empty() {
                lines.push(format!("[block {index}] {text}"));
            }
        }
        // Some server-rendered postings use only div/span text, rather than paragraph/list elements.
        for (index, node) in doc.root_element().descendants().take(20_000).enumerate() {
            let Some(raw) = node.value().as_text() else {
                continue;
            };
            let containers = node
                .ancestors()
                .filter_map(scraper::ElementRef::wrap)
                .collect::<Vec<_>>();
            if containers.iter().any(|element| {
                [
                    "script", "style", "noscript", "nav", "header", "footer", "form", "h1", "h2",
                    "h3", "h4", "p", "li", "dt", "dd", "td",
                ]
                .contains(&element.value().name())
            }) {
                continue;
            }
            let text = raw.split_whitespace().collect::<Vec<_>>().join(" ");
            if !text.is_empty() {
                lines.push(format!("[text block {index}] {text}"));
            }
        }
        let base = posting_url(final_url)?;
        for (index, link) in doc
            .select(&Selector::parse("a[href]").unwrap())
            .take(200)
            .enumerate()
        {
            if link
                .ancestors()
                .filter_map(scraper::ElementRef::wrap)
                .any(|element| ["nav", "header", "footer"].contains(&element.value().name()))
            {
                continue;
            }
            if let Some(href) = link
                .value()
                .attr("href")
                .filter(|href| !href.starts_with('#'))
            {
                if let Some(url) = base
                    .join(href)
                    .ok()
                    .and_then(|url| posting_url(url.as_str()).ok())
                {
                    let label = link.text().collect::<Vec<_>>().join(" ");
                    lines.push(format!("[link {index}] {label}: {url}"));
                }
            }
        }
        let mut text = lines.join("\n\n");
        if text.chars().count() < 100 {
            return Err("The page did not contain a readable job posting. It may require JavaScript or sign-in. Paste the description to continue.".into());
        }
        let lower = text.to_lowercase();
        if nodes.is_empty()
            && [
                "verify you are human",
                "checking your browser",
                "access denied",
                "enable javascript and cookies",
                "just a moment",
            ]
            .iter()
            .any(|phrase| lower.contains(phrase))
        {
            return Err("The site returned an access challenge instead of a posting. Paste the description to continue.".into());
        }
        let mut warnings = Vec::new();
        if text.chars().count() > MAX_SOURCE_CHARS {
            text = text.chars().take(MAX_SOURCE_CHARS).collect();
            warnings.push("Captured evidence was truncated at 200,000 characters; some details may be missing.".into());
        }
        if nodes.is_empty() {
            warnings.push("No JobPosting structured data was found; extraction uses the server-returned readable text.".into());
        }
        let mut source = Self::capture("web", url, final_url, text, warnings);
        let final_address = posting_url(final_url)?;
        if let Some(link) = doc
            .select(&Selector::parse("link[rel~='canonical'][href]").unwrap())
            .next()
        {
            if let Some(canonical) = link
                .value()
                .attr("href")
                .and_then(|href| final_address.join(href).ok())
                .and_then(|url| posting_url(url.as_str()).ok())
            {
                if canonical.origin() == final_address.origin() && canonical.path() != "/" {
                    source.canonical_url = Some(canonical.to_string());
                } else {
                    source
                        .warnings
                        .push("A cross-origin or non-posting canonical URL was ignored.".into());
                }
            }
        }
        if let Some((_, node)) = nodes.first() {
            let company = node["hiringOrganization"]["name"].as_str();
            let identifier = node["identifier"]
                .as_str()
                .or_else(|| node["identifier"]["value"].as_str())
                .map(str::to_owned)
                .or_else(|| {
                    node["identifier"]["value"]
                        .as_u64()
                        .map(|value| value.to_string())
                });
            if let (Some(company), Some(identifier)) = (company, identifier) {
                source.posting_identity = Some(PostingIdentity {
                    company: company.into(),
                    identifier,
                });
            }
        }
        source.id = source.snapshot_id();
        Ok(source)
    }
}
fn collect_postings(value: &Value, pointer: &str, depth: usize, output: &mut Vec<(String, Value)>) {
    if depth > 16 || output.len() > 50 {
        return;
    }
    match value {
        Value::Array(items) => {
            for (index, item) in items.iter().take(500).enumerate() {
                collect_postings(item, &format!("{pointer}/{index}"), depth + 1, output);
            }
        }
        Value::Object(object) => {
            let is_job = value["@type"] == "JobPosting"
                || value["@type"]
                    .as_array()
                    .is_some_and(|types| types.iter().any(|kind| kind == "JobPosting"));
            if is_job {
                output.push((pointer.into(), value.clone()));
            }
            if let Some(graph) = object.get("@graph") {
                collect_postings(graph, &format!("{pointer}/@graph"), depth + 1, output);
            }
        }
        _ => (),
    }
}

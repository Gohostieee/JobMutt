use jobmutt_lib::job_source::{NativeSource, Source, SourceProvider};
use std::sync::atomic::AtomicBool;

#[test]
fn readable_div_and_span_content_is_retained_without_script_or_navigation_text() {
    let source=Source::from_html("https://example.com/div-job","https://example.com/div-job",r#"<nav>UNRELATED_NAVIGATION</nav><script>PRIVATE_SCRIPT_TEXT</script><h1>Designer</h1><div>Example Studio is hiring a full-time Product Designer to build accessible products with engineers.</div><div><span>Required: five years of product design experience and a portfolio of shipped work.</span></div>"#).unwrap();
    assert!(source
        .text
        .contains("Required: five years of product design experience"));
    assert!(!source.text.contains("PRIVATE_SCRIPT_TEXT"));
    assert!(!source.text.contains("UNRELATED_NAVIGATION"));
}

#[test]
fn captures_one_graph_job_with_visible_evidence_and_keeps_distinct_job_candidates_separate() {
    let captured = Source::from_html("https://example.com/job", "https://example.com/careers/role", r#"<html><script type="application/ld+json">{"@graph":[{"@type":["Thing","JobPosting"],"title":"Product Designer","hiringOrganization":{"name":"Example Studio"},"description":"Design accessible tools and work with engineers."}]}</script><main><h1>Product Designer</h1><p>Example Studio builds accessible tools with engineers. The position is hybrid in Boston, Massachusetts.</p><p>Base salary: USD 120,000 to 150,000 per YEAR.</p></main></html>"#).unwrap();
    assert!(captured.text.contains("/jsonld/0/@graph/0"));
    assert!(captured
        .text
        .contains("Base salary: USD 120,000 to 150,000 per YEAR."));
    assert_eq!(captured.final_url, "https://example.com/careers/role");
    assert!(Source::from_html("https://example.com/jobs", "https://example.com/jobs", r#"<script type="application/ld+json">[{"@type":"JobPosting","title":"Designer","hiringOrganization":{"name":"Studio"}},{"@type":"JobPosting","title":"Engineer","hiringOrganization":{"name":"Studio"}}]</script>"#).unwrap_err().contains("several"));
}

#[test]
fn private_and_reserved_destinations_are_rejected_without_requesting_them() {
    for url in [
        "http://127.0.0.1/job",
        "http://2130706433/job",
        "http://169.254.169.254/",
        "http://10.1.2.3/",
        "http://[::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://[2001:db8::1]/",
        "https://localhost/",
        "https://username:password@example.com/",
        "file:///C:/Windows/win.ini",
        "https://example.com:8443/",
    ] {
        assert!(
            NativeSource.fetch(url, &AtomicBool::new(false)).is_err(),
            "allowed {url}"
        );
    }
}

#[test]
fn challenge_pages_are_not_a_successful_capture_and_long_sources_are_marked() {
    let challenge = "<h1>Verify you are human</h1><p>Enable JavaScript and cookies to continue. This page is an access challenge and does not contain a job posting for extraction.</p>";
    assert!(Source::from_html(
        "https://example.com/job",
        "https://example.com/job",
        challenge
    )
    .is_err());
    let source = Source::from_html(
        "https://example.com/job",
        "https://example.com/job",
        &format!(
            "<h1>Product Designer at Example Studio</h1><p>{}</p>",
            "A useful responsibility. ".repeat(12_000)
        ),
    )
    .unwrap();
    assert_eq!(source.text.chars().count(), 200_000);
    assert!(source
        .warnings
        .iter()
        .any(|warning| warning.contains("truncated")));
}

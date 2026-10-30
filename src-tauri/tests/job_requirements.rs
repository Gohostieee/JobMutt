use jobmutt_lib::{
    job_requirements::{source_blocks, validate_analysis},
    job_source::Source,
};
use serde_json::{json, Value};

fn fixture() -> (Source, Value) {
    let source = Source::pasted("https://example.com/job", "Release Engineer at Example Studio\nRequirements: 5+ years of experience. Go, Java/Kotlin or another modern language.\nPreferred: AWS infrastructure experience.\nOur stack: Backstage and PostgreSQL.\nMentor and coach engineers.\nApply independently without live AI unless authorized.").unwrap();
    let points = [
        ("required", "5+ years of experience.", "b2"),
        (
            "required",
            "Go, Java/Kotlin or another modern language.",
            "b2",
        ),
        ("preferred", "AWS infrastructure experience.", "b3"),
        ("technology", "Backstage", "b4"),
        ("technology", "PostgreSQL", "b4"),
        ("responsibility", "Mentor engineers.", "b5"),
        ("responsibility", "Coach engineers.", "b5"),
        (
            "condition",
            "Apply independently without live AI unless authorized.",
            "b6",
        ),
    ];
    let blocks = source_blocks(&source).unwrap();
    let value = json!({"requirementAnalysis":{"version":1,
        "items":points.iter().enumerate().map(|(i,(category,text,block))|json!({"id":format!("r{}",i+1),"category":category,"text":text,"sourceBlockIds":[block],"evidence":[{"sourceId":source.id,"quote":blocks.iter().find(|b|b.id==*block).unwrap().text}]})).collect::<Vec<_>>(),
        "coverage":blocks.iter().map(|block|if block.id=="b1" {json!({"blockId":block.id,"disposition":"context","reason":"Role identity"})} else {json!({"blockId":block.id,"disposition":"extracted","reason":null})}).collect::<Vec<_>>()}});
    (source, value)
}

#[test]
fn source_review_accepts_multiple_points_per_bullet_and_preserved_alternatives() {
    let (source, value) = fixture();
    validate_analysis(&value, &source).unwrap();
}

#[test]
fn omitted_invented_and_duplicate_passages_are_rejected() {
    let (source, value) = fixture();
    let mut missing = value.clone();
    missing["requirementAnalysis"]["coverage"]
        .as_array_mut()
        .unwrap()
        .pop();
    assert!(validate_analysis(&missing, &source).is_err());
    let mut invented = value.clone();
    invented["requirementAnalysis"]["coverage"][0]["blockId"] = json!("b999");
    assert!(validate_analysis(&invented, &source).is_err());
    let mut duplicate = value.clone();
    duplicate["requirementAnalysis"]["coverage"][0]["blockId"] = json!("b2");
    assert!(validate_analysis(&duplicate, &source).is_err());
}

#[test]
fn real_quote_in_wrong_passage_and_wrong_source_are_rejected() {
    let (source, mut value) = fixture();
    value["requirementAnalysis"]["items"][0]["sourceBlockIds"] = json!(["b3"]);
    assert!(validate_analysis(&value, &source).is_err());
    value["requirementAnalysis"]["items"][0]["sourceBlockIds"] = json!(["b2"]);
    value["requirementAnalysis"]["items"][0]["evidence"][0]["sourceId"] = json!("other-source");
    assert!(validate_analysis(&value, &source).is_err());
}

#[test]
fn duplicate_points_empty_text_and_coverage_contradictions_are_rejected() {
    let (source, value) = fixture();
    let mut duplicate = value.clone();
    let item = duplicate["requirementAnalysis"]["items"][0].clone();
    duplicate["requirementAnalysis"]["items"]
        .as_array_mut()
        .unwrap()
        .push(item);
    assert!(validate_analysis(&duplicate, &source).is_err());
    let mut empty = value.clone();
    empty["requirementAnalysis"]["items"][0]["text"] = json!("  ");
    assert!(validate_analysis(&empty, &source).is_err());
    let mut contradiction = value.clone();
    contradiction["requirementAnalysis"]["coverage"][1] =
        json!({"blockId":"b2","disposition":"context","reason":"Not relevant"});
    assert!(validate_analysis(&contradiction, &source).is_err());
}

#[test]
fn legacy_source_numbering_handles_unicode_and_has_no_global_passage_gate() {
    let source = Source::pasted(
        "https://example.com/job",
        &format!("Role\n{}", "é".repeat(3601)),
    )
    .unwrap();
    let blocks = source_blocks(&source).unwrap();
    assert_eq!(blocks.len(), 4);
    assert_eq!(blocks[1].text.chars().count(), 1800);
    let large = Source::pasted(
        "https://example.com/job",
        &"A role requirement\n".repeat(401),
    )
    .unwrap();
    assert_eq!(source_blocks(&large).unwrap().len(), 401);
}

use crate::job_source::Source;
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceBlock {
    pub id: String,
    pub text: String,
}

/// Number every nonempty passage ourselves, so coverage cannot invent its own denominator.
pub fn source_blocks(source: &Source) -> Result<Vec<SourceBlock>, String> {
    let mut blocks = Vec::new();
    for line in source
        .text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
    {
        let chars: Vec<_> = line.chars().collect();
        for chunk in chars.chunks(1800) {
            let text = chunk.iter().collect::<String>().trim().to_owned();
            if !text.is_empty() {
                blocks.push(SourceBlock {
                    id: format!("b{}", blocks.len() + 1),
                    text,
                });
            }
        }
    }
    Ok(blocks)
}

pub fn validate_agent_analysis(result: &Value, sources: &[Source]) -> Result<(), String> {
    let analysis = &result["requirementAnalysis"];
    let mut reviewed = BTreeSet::new();
    for id in analysis["review"]["sourceIds"]
        .as_array()
        .ok_or("The agent's source review is missing.")?
    {
        let id = id.as_str().unwrap_or("");
        if !sources.iter().any(|source| source.id == id) || !reviewed.insert(id) {
            return Err("The agent's review cites an uncaptured or repeated source.".into());
        }
    }
    if reviewed.is_empty() {
        return Err("The agent did not review any saved source evidence.".into());
    }
    let mut ids = BTreeSet::new();
    let mut statements = BTreeSet::new();
    for item in analysis["items"]
        .as_array()
        .ok_or("The requirement points are missing.")?
    {
        let text = normalized(item["text"].as_str().unwrap_or(""));
        if !ids.insert(item["id"].as_str().unwrap_or(""))
            || text.is_empty()
            || !statements.insert((item["category"].as_str().unwrap_or(""), text.to_lowercase()))
        {
            return Err("The agent returned empty or duplicate requirement points.".into());
        }
        let evidence = item["evidence"]
            .as_array()
            .ok_or("A requirement has no source evidence.")?;
        if evidence.is_empty() {
            return Err("A requirement has no source evidence.".into());
        }
        for reference in evidence {
            let id = reference["sourceId"].as_str().unwrap_or("");
            let quote = normalized(reference["quote"].as_str().unwrap_or(""));
            let source = sources
                .iter()
                .find(|source| source.id == id)
                .ok_or("A requirement cited an uncaptured source.")?;
            if !reviewed.contains(id)
                || quote.is_empty()
                || !normalized(&source.text).contains(&quote)
            {
                return Err("A requirement quotation is missing from its reviewed source.".into());
            }
        }
    }
    Ok(())
}

fn normalized(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Structural coverage and quotation checks. Classification/semantic completeness still depend on extraction.
pub fn validate_analysis(result: &Value, source: &Source) -> Result<(), String> {
    let blocks = source_blocks(source)?;
    let blocks: BTreeMap<_, _> = blocks
        .iter()
        .map(|block| (block.id.as_str(), normalized(&block.text)))
        .collect();
    let analysis = &result["requirementAnalysis"];
    let items = analysis["items"]
        .as_array()
        .ok_or("The requirement breakdown is missing.")?;
    let coverage = analysis["coverage"]
        .as_array()
        .ok_or("The source review is missing.")?;
    let mut ids = BTreeSet::new();
    let mut statements = BTreeSet::new();
    let mut referenced = BTreeSet::new();
    for item in items {
        let id = item["id"]
            .as_str()
            .ok_or("A requirement has no identity.")?;
        let text = normalized(item["text"].as_str().unwrap_or(""));
        let category = item["category"].as_str().unwrap_or("");
        if !ids.insert(id) || text.is_empty() || !statements.insert((category, text.to_lowercase()))
        {
            return Err(
                "The requirement breakdown contains empty or duplicate statements/identities."
                    .into(),
            );
        }
        let mut item_blocks = BTreeSet::new();
        for block in item["sourceBlockIds"]
            .as_array()
            .ok_or("A requirement has no source passages.")?
        {
            let id = block.as_str().unwrap_or("");
            if !blocks.contains_key(id) || !item_blocks.insert(id) {
                return Err(
                    "A requirement references an unknown or repeated source passage.".into(),
                );
            }
            referenced.insert(id);
        }
        if item_blocks.is_empty() {
            return Err("A requirement has no source passages.".into());
        }
        let quotes = item["evidence"]
            .as_array()
            .ok_or("A requirement has no quotations.")?;
        if quotes.is_empty() {
            return Err("A requirement has no quotations.".into());
        }
        for quote in quotes {
            let text = normalized(quote["quote"].as_str().unwrap_or(""));
            if quote["sourceId"] != source.id
                || text.is_empty()
                || !item_blocks.iter().any(|id| blocks[*id].contains(&text))
            {
                return Err(
                    "A requirement quotation does not belong to its cited source passages.".into(),
                );
            }
        }
        for id in &item_blocks {
            if !quotes.iter().any(|quote| {
                blocks[*id].contains(&normalized(quote["quote"].as_str().unwrap_or("")))
            }) {
                return Err("A requirement source passage has no supporting quotation.".into());
            }
        }
    }
    let mut reviewed = BTreeSet::new();
    for entry in coverage {
        let id = entry["blockId"].as_str().unwrap_or("");
        if !blocks.contains_key(id) || !reviewed.insert(id) {
            return Err("The requirement review repeats or invents a source passage.".into());
        }
        match entry["disposition"].as_str() {
            Some("extracted") if referenced.contains(id) && entry["reason"].is_null() => {},
            Some("context") if !referenced.contains(id)
                && entry["reason"].as_str().is_some_and(|reason| !reason.trim().is_empty()) => {},
            _ => return Err("The source review disagrees with the extracted requirements or omits a context reason.".into()),
        }
    }
    if reviewed.len() != blocks.len() {
        return Err("The requirement review omitted source passages. No job was published; retry the import.".into());
    }
    Ok(())
}

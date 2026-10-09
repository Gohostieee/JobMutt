use crate::resumes::ResumeRecord;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::sync::OnceLock;

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditTarget {
    pub section_id: String,
    pub item_id: Option<String>,
    pub role_id: Option<String>,
    pub field: Option<String>,
    pub bullet: Option<usize>,
    pub rich_path: Option<Vec<usize>>,
}

const PROTECTED: &[&str] = &[
    "startOnNewPage",
    "layout",
    "keywordLayout",
    "inlineLink",
    "hidden",
    "columns",
    "keepTogether",
    "newPage",
    "showHeading",
    "icon",
    "iconColor",
    "type",
];
fn editable(value: &Value) -> Value {
    match value {
        Value::Object(fields) => Value::Object(
            fields
                .iter()
                .filter(|(key, _)| {
                    !PROTECTED.contains(&key.as_str())
                        && !(fields.contains_key("dates")
                            && ["period", "date"].contains(&key.as_str()))
                })
                .map(|(key, value)| (key.clone(), editable(value)))
                .collect(),
        ),
        Value::Array(items) => Value::Array(items.iter().map(editable).collect()),
        _ => value.clone(),
    }
}

impl EditTarget {
    pub fn pointer(&self, data: &Value) -> Result<String, String> {
        let mut pointer = match self.section_id.as_str() {
            "basics" => "/basics".to_owned(),
            "summary" => "/summary".to_owned(),
            section if data["sections"].get(section).is_some() => format!("/sections/{section}"),
            section => {
                let index = data["customSections"]
                    .as_array()
                    .and_then(|items| items.iter().position(|item| item["id"] == section))
                    .ok_or("The selected section no longer exists.")?;
                format!("/customSections/{index}")
            }
        };
        if let Some(id) = &self.item_id {
            let collection = if self.section_id == "basics" {
                "customFields"
            } else {
                "items"
            };
            let index = data
                .pointer(&format!("{pointer}/{collection}"))
                .and_then(Value::as_array)
                .and_then(|items| items.iter().position(|item| item["id"] == *id))
                .ok_or("The selected entry no longer exists.")?;
            pointer.push_str(&format!("/{collection}/{index}"));
        }
        if let Some(id) = &self.role_id {
            if self.item_id.is_none() {
                return Err("A role must belong to an entry.".into());
            }
            let index = data
                .pointer(&format!("{pointer}/roles"))
                .and_then(Value::as_array)
                .and_then(|items| items.iter().position(|item| item["id"] == *id))
                .ok_or("The selected role no longer exists.")?;
            pointer.push_str(&format!("/roles/{index}"));
        }
        if let Some(field) = &self.field {
            if field.contains(['/', '~'])
                || PROTECTED.contains(&field.as_str())
                || field == "id"
                || field == "metadata"
            {
                return Err("This field cannot be changed through an AI edit.".into());
            }
            if ["date", "period"].contains(&field.as_str())
                && data.pointer(&format!("{pointer}/dates")).is_some()
            {
                return Err(
                    "Select structured dates rather than their derived display text.".into(),
                );
            }
            pointer.push_str(&format!("/{field}"));
        }
        if let Some(index) = self.bullet {
            if self.item_id.is_none() || self.field.is_some() || self.rich_path.is_some() {
                return Err("Invalid bullet target.".into());
            }
            pointer.push_str(&format!("/bullets/{index}"));
        }
        if data.pointer(&pointer).is_none() {
            return Err("The selected content no longer exists.".into());
        }
        Ok(pointer)
    }

    pub fn content(&self, data: &Value) -> Result<Value, String> {
        let pointer = self.pointer(data)?;
        let value = data.pointer(&pointer).ok_or("Missing content.")?;
        if let Some(path) = &self.rich_path {
            let html = value
                .as_str()
                .ok_or("This text target has no rich content.")?;
            let range = rich_range(html, path)?;
            return Ok(json!(&html[range]));
        }
        Ok(editable(value))
    }

    pub fn apply(
        &self,
        previous: &ResumeRecord,
        replacement: Value,
        instruction: &str,
    ) -> Result<ResumeRecord, String> {
        let mut record = previous.clone();
        let pointer = self.pointer(&record.data)?;
        let current = record
            .data
            .pointer(&pointer)
            .ok_or("Missing content.")?
            .clone();
        let next = if let Some(path) = &self.rich_path {
            let html = current.as_str().ok_or("Invalid rich-text target.")?;
            let range = rich_range(html, path)?;
            let text = replacement
                .as_str()
                .ok_or("The replacement must be text.")?;
            let mut next = html.to_owned();
            next.replace_range(range, &escape_html(text));
            json!(next)
        } else {
            merge_content(&current, &replacement, instruction, self.field.as_deref())?
        };
        let mut next = if self.bullet.is_some() {
            json!(canonical_trim(next.as_str().ok_or("Invalid bullet.")?))
        } else {
            next
        };
        if self.field.as_deref() == Some("bullets") {
            normalize_bullets(&mut next)?;
        }
        *record.data.pointer_mut(&pointer).ok_or("Missing target.")? = next;
        let page = record.data["metadata"]["page"].clone();
        normalize_changed_dates(&previous.data, &mut record.data, &page)?;
        validate_data(&record.data)?;
        record.updated_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        Ok(record)
    }
}

fn normalize_changed_dates(
    previous: &Value,
    current: &mut Value,
    page: &Value,
) -> Result<(), String> {
    if let Some(fields) = current.as_object_mut() {
        if let Some(dates) = fields.get_mut("dates") {
            if previous.get("dates") != Some(dates) {
                if dates.get("raw") == previous["dates"].get("raw") {
                    dates.as_object_mut().ok_or("Invalid dates.")?.remove("raw");
                }
                let text = format_dates(dates, page)?;
                let field = if fields.contains_key("period") {
                    "period"
                } else {
                    "date"
                };
                fields.insert(field.into(), json!(text));
            }
        }
        for (key, child) in fields {
            normalize_changed_dates(&previous[key], child, page)?;
        }
    } else if let Some(items) = current.as_array_mut() {
        for (index, child) in items.iter_mut().enumerate() {
            let old = child
                .get("id")
                .and_then(|id| {
                    previous
                        .as_array()?
                        .iter()
                        .find(|value| value.get("id") == Some(id))
                })
                .unwrap_or(&previous[index]);
            normalize_changed_dates(old, child, page)?;
        }
    }
    Ok(())
}
fn format_dates(dates: &Value, page: &Value) -> Result<String, String> {
    if let Some(raw) = dates["raw"].as_str() {
        return Ok(raw.into());
    }
    static FORMATS: OnceLock<Value> = OnceLock::new();
    let formats =
        FORMATS.get_or_init(|| serde_json::from_str(include_str!("date-formatting.json")).unwrap());
    let locale = page["locale"].as_str().unwrap_or("en-US");
    let format = page["dateFormat"].as_str().unwrap_or("short");
    let table = &formats[locale];
    let endpoint = |value: &Value| -> Result<String, String> {
        let Some(value) = value.as_str() else {
            return Ok(String::new());
        };
        let Some((year, month)) = value.split_once('-') else {
            return Ok(value.into());
        };
        if format == "iso" {
            return Ok(value.into());
        }
        if format == "numeric" {
            return Ok(format!("{month}/{year}"));
        }
        if table["calendar"] != "gregory" {
            return Err("Use the guided editor for date changes in this calendar. Other text changes remain available.".into());
        }
        let month: usize = month.parse().map_err(|_| "Invalid month.")?;
        let template = table[format][month.checked_sub(1).ok_or("Invalid month.")?]
            .as_str()
            .ok_or("Unsupported date format.")?;
        let numeric_year: u32 = year.parse().map_err(|_| "Invalid year.")?;
        let printed = if numeric_year < 100 {
            (numeric_year + 1900).to_string()
        } else {
            numeric_year.to_string()
        };
        let localized = printed
            .chars()
            .map(|digit| {
                table["digits"][digit.to_digit(10).unwrap() as usize]
                    .as_str()
                    .unwrap_or("")
            })
            .collect::<String>();
        Ok(template.replace("{year}", &localized))
    };
    let start = endpoint(&dates["start"])?;
    let end = if dates["present"] == true {
        table["present"].as_str().unwrap_or("Present").into()
    } else {
        endpoint(&dates["end"])?
    };
    Ok(if !start.is_empty() && !end.is_empty() {
        format!("{start} – {end}")
    } else {
        format!("{start}{end}")
    })
}

fn permits_structure(instruction: &str, collection: Option<&str>, addition: bool) -> bool {
    static REQUEST: OnceLock<regex::Regex> = OnceLock::new();
    REQUEST.get_or_init(|| regex::Regex::new(r"(?i)\b(add|insert|create|remove|delete)\s+(?:(?:a|an|the|this|that|one|two|three|new|another|first|last|duplicate|extra|all|\d+)\s+){0,4}(bullets?|roles?|jobs?|entries|entry|items?|positions?|keywords?|contacts?|skills?|projects?|awards?|certifications?|courses?|languages?|references?|profiles?|interests?)\b").unwrap())
        .captures_iter(instruction).any(|capture| {
            let adding = ["add", "insert", "create"].contains(&capture[1].to_lowercase().as_str());
            if adding != addition { return false; }
            let noun = capture[2].to_lowercase();
            match collection {
                Some("bullets") => noun.starts_with("bullet"),
                Some("roles") => noun.starts_with("role"),
                Some("keywords") => noun.starts_with("keyword"),
                Some("customFields") => noun.starts_with("contact"),
                Some("items") => !["bullet", "role", "keyword", "contact"].iter().any(|prefix| noun.starts_with(prefix)),
                _ => false,
            }
        })
}

fn merge_content(
    current: &Value,
    proposed: &Value,
    instruction: &str,
    collection: Option<&str>,
) -> Result<Value, String> {
    match (current, proposed) {
        (Value::Object(old), Value::Object(new)) => {
            let expected = editable(current);
            let expected = expected.as_object().unwrap();
            if expected.keys().collect::<Vec<_>>() != new.keys().collect::<Vec<_>>() {
                return Err("Codex returned fields outside the selected content contract.".into());
            }
            let mut merged = old.clone();
            for (key, value) in new {
                if key == "id" {
                    if old.get(key) != Some(value) {
                        return Err("Existing content identities cannot change.".into());
                    }
                } else {
                    let mut replacement = merge_content(&old[key], value, instruction, Some(key))?;
                    if key == "bullets" {
                        normalize_bullets(&mut replacement)?;
                    }
                    merged.insert(key.clone(), replacement);
                }
            }
            Ok(Value::Object(merged))
        }
        (Value::Array(old), Value::Array(new)) => {
            let addition = permits_structure(instruction, collection, true);
            let removal = permits_structure(instruction, collection, false);
            if new.len() > old.len() && !addition || new.len() < old.len() && !removal {
                return Err("Adding or removing content requires an explicit instruction.".into());
            }
            let mut seen = std::collections::HashSet::new();
            let mut result = Vec::new();
            for (index, value) in new.iter().enumerate() {
                if let Some(id) = value.get("id") {
                    let key = id
                        .as_str()
                        .ok_or("New content must use an empty identity.")?;
                    if !key.is_empty() && !seen.insert(key.to_owned()) {
                        return Err("Duplicate entry identity.".into());
                    }
                    if let Some(source) = old.iter().find(|item| item.get("id") == Some(id)) {
                        result.push(merge_content(source, value, instruction, None)?);
                    } else if addition && key.is_empty() {
                        let prototype = old.first().ok_or(
                            "Add the first entry with the manual editor before editing this list.",
                        )?;
                        let mut prototype = prototype.clone();
                        prototype["id"] = json!("");
                        let mut item = merge_content(&prototype, value, instruction, None)?;
                        item["id"] = json!(uuid::Uuid::new_v4().to_string());
                        result.push(item);
                    } else {
                        return Err("The replacement contains an unknown entry identity.".into());
                    }
                } else if let Some(source) = old.get(index).or_else(|| old.first()) {
                    result.push(merge_content(source, value, instruction, None)?);
                } else if value.is_string() {
                    result.push(value.clone());
                } else {
                    return Err("Unsupported new content.".into());
                }
            }
            if !removal
                && old
                    .iter()
                    .filter_map(|item| item.get("id"))
                    .any(|id| !result.iter().any(|item| item.get("id") == Some(id)))
            {
                return Err(
                    "Removing existing entries requires an explicit removal instruction.".into(),
                );
            }
            Ok(Value::Array(result))
        }
        (Value::String(_), Value::String(text)) if text.len() <= 100_000 => Ok(json!(text)),
        (Value::Number(_), Value::Number(_))
        | (Value::Bool(_), Value::Bool(_))
        | (Value::Null, Value::Null) => Ok(proposed.clone()),
        (Value::Null, Value::String(_)) | (Value::String(_), Value::Null) => Ok(proposed.clone()),
        _ => Err("The replacement has an invalid content type.".into()),
    }
}

pub fn replacement_schema(content: &Value) -> Value {
    fn shape(value: &Value) -> Value {
        match value {
            Value::Object(fields) => {
                let properties: Map<String, Value> = fields
                    .iter()
                    .map(|(key, value)| {
                        (
                            key.clone(),
                            if key == "id" {
                                json!({"type":"string", "enum":[value, ""]})
                            } else {
                                shape(value)
                            },
                        )
                    })
                    .collect();
                json!({"type":"object", "required":fields.keys().collect::<Vec<_>>(), "properties":properties,"additionalProperties":false})
            }
            Value::Array(items) => {
                let schemas: Vec<Value> = items.iter().map(shape).collect();
                let item = if schemas.is_empty() {
                    json!({"type":"string"})
                } else if schemas.len() == 1 {
                    schemas[0].clone()
                } else {
                    json!({"anyOf":schemas})
                };
                json!({"type":"array","items":item})
            }
            Value::String(_) => json!({"type":["string","null"]}),
            Value::Null => json!({"type":["string","null"]}),
            Value::Bool(_) => json!({"type":"boolean"}),
            Value::Number(_) => json!({"type":"number"}),
        }
    }
    json!({"type":"object","properties":{"replacement":shape(content)},"required":["replacement"],"additionalProperties":false})
}

pub fn validate_data(data: &Value) -> Result<(), String> {
    static VALIDATOR: OnceLock<Result<jsonschema::Validator, String>> = OnceLock::new();
    let validator = VALIDATOR
        .get_or_init(|| {
            let schema: Value = serde_json::from_str(include_str!("resume-write-schema.json"))
                .map_err(|error| error.to_string())?;
            jsonschema::options()
                .should_validate_formats(true)
                .build(&schema)
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(|error| error.clone())?;
    if !validator.is_valid(data) {
        return Err("Codex returned content that does not match the resume contract.".into());
    }
    fn visit(value: &Value) -> Result<(), String> {
        if let Some(fields) = value.as_object() {
            if let Some(bullets) = fields.get("bullets") {
                if fields.contains_key("description") {
                    return Err("Experience must use bullets.".into());
                }
                let tags = regex::Regex::new(r"(?i)</?[a-z][^>]*>").unwrap();
                for bullet in bullets.as_array().ok_or("Invalid bullet array.")? {
                    let text = bullet.as_str().ok_or("A bullet must be text.")?;
                    if canonical_trim(text).is_empty()
                        || text.contains(['\r', '\n'])
                        || tags.is_match(text)
                    {
                        return Err(
                            "Each experience bullet must contain one nonempty plain-text line."
                                .into(),
                        );
                    }
                }
            }
            for child in fields.values() {
                visit(child)?;
            }
        } else if let Some(items) = value.as_array() {
            for child in items {
                visit(child)?;
            }
        }
        Ok(())
    }
    visit(data)
}

fn escape_html(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn normalize_bullets(value: &mut Value) -> Result<(), String> {
    for bullet in value.as_array_mut().ok_or("Invalid bullets.")? {
        *bullet = json!(canonical_trim(bullet.as_str().ok_or("Invalid bullet.")?));
    }
    Ok(())
}

// ECMAScript String.trim is the canonical Zod bullet transform. Its whitespace
// set differs from Rust at BOM and NEXT LINE.
fn canonical_trim(text: &str) -> &str {
    text.trim_matches(|character| {
        matches!(character,
        '\u{0009}'..='\u{000d}' | '\u{0020}' | '\u{00a0}' | '\u{1680}' |
        '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' |
        '\u{205f}' | '\u{3000}' | '\u{feff}')
    })
}

// Canonical rich content uses explicit element tags. Preserve every byte outside the selected element.
fn rich_range(html: &str, requested: &[usize]) -> Result<std::ops::Range<usize>, String> {
    if requested.is_empty() || html.len() > 200_000 {
        return Err("Invalid rich-text selection.".into());
    }
    let tags = regex::Regex::new(
        r#"(?s)<!--.*?-->|</?([a-zA-Z][a-zA-Z0-9]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>"#,
    )
    .unwrap();
    let mut stack: Vec<(String, Vec<usize>, usize, usize)> = Vec::new();
    let mut root_count = 0;
    for capture in tags.captures_iter(html) {
        let token = capture.get(0).unwrap();
        let Some(tag) = capture.get(1) else {
            continue;
        };
        let name = tag.as_str().to_lowercase();
        if token.as_str().starts_with("</") {
            let Some((opened, path, start, _)) = stack.pop() else {
                return Err("This rich-text block cannot be safely selected.".into());
            };
            if opened != name {
                return Err("This rich-text block has unmatched tags.".into());
            }
            if path == requested {
                return Ok(start..token.start());
            }
        } else {
            let mut path = stack
                .last()
                .map(|entry| entry.1.clone())
                .unwrap_or_default();
            let index = if let Some(parent) = stack.last_mut() {
                let index = parent.3;
                parent.3 += 1;
                index
            } else {
                let index = root_count;
                root_count += 1;
                index
            };
            path.push(index);
            if ["br", "hr", "img", "input", "meta", "link", "wbr"].contains(&name.as_str())
                || token.as_str().ends_with("/>")
            {
                continue;
            }
            stack.push((name, path, token.end(), 0));
        }
    }
    Err("This rich-text block is no longer available. Select the whole field instead.".into())
}

use serde::Serialize;
use serde_json::{json, Value};

fn object(properties: Value, required: &[&str]) -> Value {
    json!({"type":"object","properties":properties,"required":required,"additionalProperties":false})
}

pub fn default_presentation() -> Value {
    json!({"renderer":"pdfkit","template":"classic-serif","version":1})
}

pub fn record_schema(profile: bool) -> Value {
    let mut properties = json!({
        "version":{"type":"integer","const":if profile {1} else {2}},
        "id":{"type":"string","format":"uuid","pattern":"^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$"},
        "name":{"type":"string","minLength":1,"maxLength":100},
        "createdAt":{"type":"string","format":"date-time","pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]+)?Z$"},
        "updatedAt":{"type":"string","format":"date-time","pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]+)?Z$"},
        "data":{"type":"object","description":"Complete canonical resume data. Use get_workspace_schema for its schema and defaults; preserve every field when saving."}
    });
    let mut required = vec!["version", "id", "createdAt", "updatedAt", "data"];
    if profile {
        properties["sectionOrder"] =
            json!({"type":"array","items":{"type":"string"},"uniqueItems":true});
        required.push("sectionOrder");
    } else {
        required.push("name");
        properties["presentation"] = json!({
            "type":"object", "additionalProperties":false,
            "description":"New resumes default to the reference classic-serif presentation when omitted. Preserve the returned presentation when editing.",
            "default":default_presentation(),
            "properties":{"renderer":{"const":"pdfkit"},"template":{"enum":["single-column","classic-serif"]},"version":{"const":1}},
            "required":["renderer","template","version"]
        });
    }
    object(properties, &required)
}

pub fn definitions() -> Vec<CommandDefinition> {
    let mut tools = Vec::new();
    let mut add = |name: &'static str,
                   description: &'static str,
                   schema: Value,
                   read_only: bool,
                   external: bool| {
        tools.push(CommandDefinition {
            name: name.into(),
            command: super::command_name(name).into(),
            description: description.into(),
            input_schema: schema,
            read_only,
            external,
        });
    };
    let empty = object(json!({}), &[]);
    add(
        "status",
        "Report the CLI version and whether it is connected to the desktop app.",
        empty.clone(),
        true,
        false,
    );
    let id = json!({"type":"string","format":"uuid"});
    let by_id = object(json!({"id":id}), &["id"]);
    let string = json!({"type":"string"});
    add("get_workspace_schema", "Get the canonical data schema, empty data template, and record envelopes for creating or changing any profile/resume field, section, or styling setting.", empty.clone(), true, false);
    add(
        "list_resumes",
        "Read all saved resume records and library warnings.",
        empty.clone(),
        true,
        false,
    );
    add("open_resume", "Read a full resume, including all content and presentation settings. Keep this record as previous when saving/deleting.", by_id.clone(), true, false);
    add("create_resume", "Create a complete version 2 resume. An omitted presentation defaults to the reference classic-serif template. Repeating the identical record is safe; an existing different record is never overwritten.", object(json!({"record":record_schema(false)}), &["record"]), false, false);
    add("resume_from_profile", "Create an independent resume from a saved profile using the desktop app's conversion. Requires the app. Private notes and cover letters are excluded. Supply id to reconcile a retry; the CLI generates one when omitted. Optional name and format (a4 or letter).", object(json!({"id":id,"profileId":id,"name":{"type":"string","minLength":1,"maxLength":100},"format":{"enum":["a4","letter"]}}), &["id","profileId"]), false, false);
    add("check_resume", "Render a saved resume in the desktop app and check extracted text, page bounds, and blank pages. Returns a report; exit 2 means checks failed. Factual accuracy and visual approval still require review.", by_id.clone(), true, false);
    add("preview_resume", "Use the desktop app to render a saved resume into a new output directory containing resume.pdf, a PNG for every page, and report.json. Inspect the images before approving the document. Exit 2 means checks failed; artifacts remain available for diagnosis.", object(json!({"id":id,"output":{"type":"string","minLength":1}}), &["id","output"]), false, false);
    add("export_resume", "Export the saved resume through the app's renderer to an output PDF file after document checks pass. Existing files are protected unless overwrite is true. Returns the saved revision and SHA-256 digest.", object(json!({"id":id,"output":{"type":"string","minLength":1},"overwrite":{"type":"boolean"}}), &["id","output"]), false, false);
    add("save_resume", "Change any content, name, or styling in a resume. Supply the exact previously read record to detect concurrent edits. Advance updatedAt and preserve id/createdAt.", object(json!({"record":record_schema(false),"previous":{"type":"object"}}), &["record","previous"]), false, false);
    add("migrate_resume", "Save a legacy version 1 resume as version 2. Read get_workspace_schema, convert experience descriptions to bullets, and provide the exact previous record. Keeps a legacy backup.", object(json!({"record":record_schema(false),"previous":{"type":"object"}}), &["record","previous"]), false, false);
    add("delete_resume", "Delete a resume only if it still equals the exact previous record. This removes the saved resume from the library.", object(json!({"previous":{"type":"object"}}), &["previous"]), false, false);
    add(
        "list_profiles",
        "Read every full career profile and the active profile identity.",
        empty.clone(),
        true,
        false,
    );
    add(
        "load_profile",
        "Read the active career profile, or null if none is saved.",
        empty.clone(),
        true,
        false,
    );
    add("open_profile", "Read a full profile by identity. Keep this exact snapshot as previous when saving/deleting.", by_id.clone(), true, false);
    add(
        "activate_profile",
        "Select an existing career profile as active in the app.",
        by_id.clone(),
        false,
        false,
    );
    add("create_profile", "Create and activate a full career profile. Use get_workspace_schema for empty data; choose a UUID and timestamps. Repeating an identical candidate is safe.", object(json!({"candidate":record_schema(true)}), &["candidate"]), false, false);
    add("save_profile", "Change any profile content, name, sections, ordering, or presentation. Supply the exact previously read record; previous may be null only for the first profile.", object(json!({"candidate":record_schema(true),"previous":{"type":["object","null"]}}), &["candidate","previous"]), false, false);
    add("delete_profile", "Delete a profile only if it still equals previous. If active, the next remaining profile becomes active.", object(json!({"previous":record_schema(true)}), &["previous"]), false, false);
    add("list_jobs", "Read all saved job opportunities with full details and requirement analyses, plus import summaries and storage warnings.", empty.clone(), true, false);
    add("open_job", "Read a saved job opportunity by job identity, including its archived source references and full requirements.", by_id.clone(), true, false);
    add("import_capabilities", "Check the JobMutt import connection and available models/thinking levels before submitting an import.", empty.clone(), true, true);
    add(
        "list_imports",
        "Read job opportunities and all job import summaries.",
        empty.clone(),
        true,
        false,
    );
    add("read_import", "Read a job import's complete state and activity, optionally after a sequence number. Accepted imports run in the app's background worker.", object(json!({"id":id,"after":{"type":"integer","minimum":0}}), &["id"]), true, false);
    add("read_import_source", "Read the archived posting source owned by an import, including original source text and evidence blocks.", object(json!({"id":id,"sourceId":string}), &["id","sourceId"]), true, false);
    let import_request = object(
        json!({"id":id,"url":string,"model":string,"effort":string,"text":{"type":["string","null"]}}),
        &["id", "url", "model", "effort"],
    );
    add("submit_import", "Import a job posting URL through the app's existing agent. Choose model/effort from import_capabilities and a fresh UUID; reuse the same request to reconcile retries. Optional text supplies pasted source content.", object(json!({"request":import_request}), &["request"]), false, true);
    add(
        "cancel_import",
        "Cancel a pending job import.",
        by_id.clone(),
        false,
        false,
    );
    add(
        "retry_import",
        "Retry a stopped job import with a new request UUID and current model/effort settings.",
        object(
            json!({"id":id,"request":import_request}),
            &["id", "request"],
        ),
        false,
        true,
    );
    add(
        "resume_import_capabilities",
        "Check supported models/thinking levels for extracting career profiles from resume text.",
        empty.clone(),
        true,
        true,
    );
    add("list_resume_imports", "Read all resume-to-profile extraction runs, their source text, results, warnings, and activity. Results are drafts until saved with create_profile.", empty.clone(), true, false);
    let resume_import = object(
        json!({"id":id,"name":string,"sourceName":string,"text":string,"model":string,"effort":string,"retryOf":{"type":["string","null"],"format":"uuid"}}),
        &["id", "name", "sourceName", "text", "model", "effort"],
    );
    add("submit_resume_import", "Extract a profile draft from plain resume text with the app's background agent. Select model/effort from resume_import_capabilities. Read the resulting run, then create_profile to save it.", object(json!({"request":resume_import}), &["request"]), false, true);
    add(
        "cancel_resume_import",
        "Cancel an active resume-to-profile extraction run.",
        by_id.clone(),
        false,
        false,
    );
    add(
        "codex_connection",
        "Read the local Codex connection status.",
        empty.clone(),
        true,
        true,
    );
    add("list_edit_jobs", "Read all generated resume edits, instructions, previous/result records, status, errors, and undo state.", empty, true, false);
    let target = object(
        json!({"sectionId":string,"itemId":{"type":["string","null"]},"roleId":{"type":["string","null"]},"field":{"type":["string","null"]},"bullet":{"type":["integer","null"],"minimum":0},"richPath":{"type":["array","null"],"items":{"type":"integer","minimum":0}}}),
        &["sectionId"],
    );
    let edit = object(
        json!({"id":id,"previous":record_schema(false),"target":target,"instruction":string}),
        &["id", "previous", "target", "instruction"],
    );
    add("submit_edit", "Ask the app's existing Codex worker for a targeted resume edit. Use save_resume to directly apply changes yourself without running another model.", object(json!({"request":edit}), &["request"]), false, true);
    add(
        "cancel_edit",
        "Cancel a pending generated resume edit.",
        by_id.clone(),
        false,
        false,
    );
    add(
        "retry_edit",
        "Retry a stopped generated resume edit using a new operation UUID.",
        object(json!({"id":id,"operationId":id}), &["id", "operationId"]),
        false,
        true,
    );
    add(
        "undo_edit",
        "Undo a successful generated edit if the affected content still matches its result.",
        by_id,
        false,
        false,
    );
    tools
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandDefinition {
    pub name: String,
    pub command: String,
    pub description: String,
    pub input_schema: Value,
    pub read_only: bool,
    pub external: bool,
}

pub fn workspace_schema() -> Result<Value, String> {
    Ok(json!({
        "resumeDataSchema":serde_json::from_str::<Value>(include_str!("../resume-write-schema.json")).map_err(|error| error.to_string())?,
        "defaultData":serde_json::from_str::<Value>(include_str!("../profile-default-data.json")).map_err(|error| error.to_string())?,
        "resumeRecordSchema":record_schema(false),
        "profileRecordSchema":record_schema(true)
    }))
}

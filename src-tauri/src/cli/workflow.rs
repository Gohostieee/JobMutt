use super::{
    api::validate_resume,
    documents::{self, DocumentEngine},
};
use crate::{
    profile::ProfileRepository,
    resumes::{ResumeRecord, ResumeRepository},
};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

pub fn from_profile(
    resumes: &ResumeRepository,
    profiles: &ProfileRepository,
    engine: &dyn DocumentEngine,
    arguments: &Value,
) -> Result<Value, String> {
    let profile = profiles
        .list()?
        .profiles
        .into_iter()
        .find(|profile| profile.id == arguments["profileId"])
        .ok_or("Profile not found.")?;
    let id = arguments["id"]
        .as_str()
        .ok_or("Choose a resume identity.")?;
    let existing = resumes
        .list()?
        .records
        .into_iter()
        .find(|record| record.id == id);
    let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let created_at = existing
        .as_ref()
        .map(|record| record.created_at.as_str())
        .unwrap_or(&now);
    let updated_at = existing
        .as_ref()
        .map(|record| record.updated_at.as_str())
        .unwrap_or(created_at);
    let result = engine.execute(json!({"kind":"fromProfile","profile":profile,"id":id,"createdAt":created_at,"updatedAt":updated_at,
        "name":arguments.get("name").cloned().unwrap_or(json!("")),"format":arguments.get("format").cloned().unwrap_or(json!("a4"))}))?;
    let record: ResumeRecord =
        serde_json::from_value(result).map_err(|_| "The app returned an invalid resume record.")?;
    if record.id != id || record.created_at != created_at || record.updated_at != updated_at {
        return Err("The app returned a different resume identity or revision.".into());
    }
    validate_resume(&record)?;
    if profiles
        .list()?
        .profiles
        .iter()
        .find(|current| current.id == profile.id)
        != Some(&profile)
    {
        return Err(
            "The source profile changed during creation. Read it again before retrying.".into(),
        );
    }
    serde_json::to_value(resumes.create(record)?).map_err(|error| error.to_string())
}

#[derive(Deserialize)]
struct Rendered {
    pdf: Vec<u8>,
    report: Value,
    #[serde(default)]
    previews: Vec<Vec<u8>>,
}

pub fn document(
    resumes: &ResumeRepository,
    engine: &dyn DocumentEngine,
    operation: &str,
    arguments: &Value,
) -> Result<Value, String> {
    let record = resumes.open(arguments["id"].as_str().ok_or("Choose a saved resume.")?)?;
    let preview = operation == "preview_resume";
    let rendered: Rendered = serde_json::from_value(
        engine.execute(json!({"kind":"render","record":record,"preview":preview}))?,
    )
    .map_err(|_| "The app returned an invalid rendered document.")?;
    if !rendered.pdf.starts_with(b"%PDF-") || rendered.pdf.len() > 50 * 1024 * 1024 {
        return Err("The generated PDF is invalid or too large to export.".into());
    }
    let mut report = rendered.report;
    if !report.is_object()
        || !report["passed"].is_boolean()
        || report["pageCount"].as_u64().unwrap_or(0) == 0
    {
        return Err("The app returned an invalid document report.".into());
    }
    if resumes.open(&record.id)? != record {
        return Err("The saved resume changed while rendering. Run the command again for its latest revision.".into());
    }
    report["resumeId"] = json!(record.id);
    report["updatedAt"] = json!(record.updated_at);
    report["sha256"] = json!(format!("{:x}", Sha256::digest(&rendered.pdf)));
    if operation == "check_resume" {
        return Ok(report);
    }
    let output = documents::absolute_output(arguments)?;
    if preview {
        if rendered.previews.len() != report["pageCount"].as_u64().unwrap() as usize
            || rendered
                .previews
                .iter()
                .any(|bytes| !bytes.starts_with(b"\x89PNG\r\n\x1a\n"))
        {
            return Err("The app did not render a valid preview for every page.".into());
        }
        // A fresh directory keeps the PDF, report, and page images from different revisions apart.
        std::fs::create_dir(&output)
            .map_err(|error| format!("Choose a new preview directory: {error}"))?;
        let save = || -> Result<Value, String> {
            let pdf = output.join("resume.pdf");
            documents::write_artifact(&pdf, &rendered.pdf, false)?;
            let mut pages = Vec::new();
            for (index, bytes) in rendered.previews.iter().enumerate() {
                let path = output.join(format!("page-{:03}.png", index + 1));
                documents::write_artifact(&path, bytes, false)?;
                pages.push(path);
            }
            let report_path = output.join("report.json");
            report["pdfPath"] = json!(pdf);
            report["previewPaths"] = json!(pages);
            report["reportPath"] = json!(report_path);
            documents::write_artifact(
                &report_path,
                &serde_json::to_vec_pretty(&report).map_err(|error| error.to_string())?,
                false,
            )?;
            Ok(report.clone())
        };
        let mut save = save;
        match save() {
            Ok(result) => Ok(result),
            Err(error) => {
                let _ = std::fs::remove_dir_all(&output);
                Err(error)
            }
        }
    } else {
        if report["passed"] != true {
            return Err("The resume failed document checks. Use resumes check or resumes preview to inspect the issues before exporting.".into());
        }
        if !output
            .extension()
            .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"))
        {
            return Err("Choose an output filename ending in .pdf.".into());
        }
        documents::write_artifact(
            &output,
            &rendered.pdf,
            arguments["overwrite"].as_bool().unwrap_or(false),
        )?;
        report["pdfPath"] = json!(output);
        Ok(report)
    }
}

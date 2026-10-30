use crate::{
    job_imports::Progress,
    job_source::{posting_url, Source, SourceProvider},
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};

pub fn tool_specs() -> Value {
    let mut specs = json!([
        {"type":"function","name":"jobmutt_fetch_page","description":"Read a public job page or a relevant employer link. Saves an immutable source for citations; returns a sourceId and the first 24000 characters, with nextOffset for longer pages. Retrieval errors can be recovered by trying another source.","inputSchema":{"type":"object","properties":{"url":{"type":"string"}},"required":["url"],"additionalProperties":false}},
        {"type":"function","name":"jobmutt_read_source","description":"Read more of a captured page, or find a phrase at or after a character offset. Use nextOffset to continue. Only reads sourceIds already captured in this import.","inputSchema":{"type":"object","properties":{"sourceId":{"type":"string"},"offset":{"type":"integer","minimum":0},"query":{"type":["string","null"]}},"required":["sourceId","offset","query"],"additionalProperties":false}}
    ]);
    let schema: Value = serde_json::from_str(include_str!("job-extraction-schema.json"))
        .expect("generated extraction schema");
    specs.as_array_mut().unwrap().push(json!({"type":"function","name":"jobmutt_check_job","description":"Check your proposed complete job record against the output contract and saved source quotations before returning it. Fix any reported errors and check again. Does not save or publish a job.","inputSchema":{"type":"object","properties":{"job":schema},"required":["job"],"additionalProperties":false}}));
    specs
}

pub struct RetrievalTools<'a> {
    retrieval: &'a dyn SourceProvider,
    report: &'a dyn Fn(Progress) -> Result<(), String>,
    cancel: &'a AtomicBool,
    pub sources: Vec<Source>,
}
impl<'a> RetrievalTools<'a> {
    pub fn new(
        retrieval: &'a dyn SourceProvider,
        report: &'a dyn Fn(Progress) -> Result<(), String>,
        cancel: &'a AtomicBool,
        supplied: Option<&Source>,
    ) -> Result<Self, String> {
        let mut tools = Self {
            retrieval,
            report,
            cancel,
            sources: vec![],
        };
        if let Some(source) = supplied {
            tools.remember(source.clone())?;
        }
        Ok(tools)
    }
    fn remember(&mut self, source: Source) -> Result<usize, String> {
        if self.cancel.load(Ordering::SeqCst) {
            return Err("The import was cancelled.".into());
        }
        if !source.valid_identity() {
            return Err("The retrieval returned an invalid source identity.".into());
        }
        (self.report)(Progress::Source(source.clone()))?;
        self.sources.push(source);
        Ok(self.sources.len() - 1)
    }
    pub fn call(&mut self, name: &str, arguments: Value) -> Result<Value, String> {
        if self.cancel.load(Ordering::SeqCst) {
            return Err("The import was cancelled.".into());
        }
        match name {
            "jobmutt_check_job" => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct Args {
                    job: Value,
                }
                let args: Args = serde_json::from_value(arguments)
                    .map_err(|_| "Supply the proposed job record as job.")?;
                crate::job_imports::validate_details_sources(&args.job, &self.sources)?;
                Ok(
                    json!({"valid":true,"message":"The proposed record passed schema and archived source-reference checks. Review semantic completeness, then return the record as your final JSON."}),
                )
            }
            "jobmutt_fetch_page" => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct Args {
                    url: String,
                }
                let args: Args =
                    serde_json::from_value(arguments).map_err(|_| "Supply a public page URL.")?;
                let url = posting_url(&args.url)?.to_string();
                let index = if let Some(index) = self
                    .sources
                    .iter()
                    .position(|source| source.url == url || source.final_url == url)
                {
                    index
                } else {
                    let source = self.retrieval.fetch(&url, self.cancel)?;
                    self.remember(source)?
                };
                Ok(excerpt(&self.sources[index], 0, None))
            }
            "jobmutt_read_source" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase", deny_unknown_fields)]
                struct Args {
                    source_id: String,
                    offset: usize,
                    query: Option<String>,
                }
                let args: Args = serde_json::from_value(arguments)
                    .map_err(|_| "Supply sourceId, character offset, and query (or null).")?;
                let source = self
                    .sources
                    .iter()
                    .find(|source| source.id == args.source_id)
                    .ok_or("That sourceId has not been captured by this import.")?;
                if args.offset > source.text.chars().count()
                    || args
                        .query
                        .as_ref()
                        .is_some_and(|query| query.is_empty() || query.chars().count() > 500)
                {
                    return Err("Use an offset within the source and a nonempty search phrase up to 500 characters, or null.".into());
                }
                Ok(excerpt(source, args.offset, args.query.as_deref()))
            }
            _ => Err("This import tool is not available.".into()),
        }
    }
}
pub fn excerpt(source: &Source, offset: usize, query: Option<&str>) -> Value {
    let chars: Vec<_> = source.text.chars().collect();
    let offset = offset.min(chars.len());
    let tail: String = chars[offset..].iter().collect();
    let found = query.and_then(|query| tail.find(query));
    let start = found
        .map(|index| offset + tail[..index].chars().count())
        .unwrap_or(offset);
    let end = (start + 24_000).min(chars.len());
    json!({"sourceId":source.id,"sourceType":source.kind,"requestedUrl":source.url,"finalUrl":source.final_url,"capturedAt":source.captured_at,"warnings":source.warnings,
        "characters":chars.len(),"offset":start,"nextOffset":if end<chars.len(){Some(end)}else{None},"queryFound":query.map(|_|found.is_some()),"text":chars[start..end].iter().collect::<String>()})
}

use super::import::{AgentRequest, AgentTask};
use super::*;
use crate::{
    job_imports::{Capabilities, ImportProvider, Progress, Settings},
    profile_imports::ResumeImportProvider,
};

struct ProfileTask;
impl AgentTask for ProfileTask {
    fn call(&mut self, name: &str, arguments: Value) -> Result<Value, String> {
        if name != "jobmutt_check_profile" {
            return Err("Unknown resume import tool.".into());
        }
        crate::profile_imports::profile_from_output(
            &arguments["profile"],
            "Imported profile",
            &uuid::Uuid::new_v4().to_string(),
        )?;
        Ok(json!({"valid":true}))
    }
    fn validate(&self, value: &Value) -> Result<(), String> {
        crate::profile_imports::profile_from_output(
            value,
            "Imported profile",
            &uuid::Uuid::new_v4().to_string(),
        )
        .map(|_| ())
    }
    fn correction(&self, feedback: &str) -> String {
        format!("Native validation rejected the profile: {feedback}. Repair the affected fields, call jobmutt_check_profile, and return the complete corrected profile. Preserve every supported detail from the resume.")
    }
}
impl ResumeImportProvider for CodexGenerator {
    fn capabilities(&self) -> Result<Capabilities, String> {
        ImportProvider::capabilities(self)
    }
    fn extract_resume(
        &self,
        text: &str,
        settings: &Settings,
        report: &dyn Fn(Progress) -> Result<(), String>,
        cancel: &AtomicBool,
    ) -> Result<Value, String> {
        let schema: Value =
            serde_json::from_str(include_str!("../profile-import-output-schema.json"))
                .map_err(|e| e.to_string())?;
        let tools = json!([{"name":"jobmutt_check_profile","description":"Check the complete extracted profile against JobMutt's canonical career content contract before returning it. Repair any reported fields.","inputSchema":{"type":"object","properties":{"profile":schema.clone()},"required":["profile"],"additionalProperties":false}}]);
        self.run_import_agent(settings, report, cancel, AgentRequest {
            web: false,
            instructions: include_str!("../prompts/profile-import.md"),
            input: json!([{"type":"text","text":serde_json::to_string(&json!({"task":"Extract the entire career profile from this resume. Check your draft and review every section for omissions before returning it.","resumeText":text})).map_err(|e| e.to_string())?}]),
            schema, tools,
        }, &mut ProfileTask)
    }
}

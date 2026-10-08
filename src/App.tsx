import { useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function App() {
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function greet() {
    if (pending || !name.trim()) return;
    setError("");
    setMessage("");
    if (!isTauri()) {
      setError("Open the desktop app with npm run tauri dev to call Rust.");
      return;
    }
    setPending(true);
    try {
      setMessage(await invoke<string>("greet", { name: name.trim() }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background p-6 text-foreground">
      <Card className="w-full max-w-md">
        <CardHeader>
          <p className="mb-2 text-xs font-medium uppercase tracking-widest text-muted-foreground">JobMutt</p>
          <CardTitle className="text-2xl">Your app starts here.</CardTitle>
          <CardDescription>Built with TypeScript, Tailwind CSS, and shadcn/ui.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={(event) => {
            event.preventDefault();
            void greet();
          }}>
            <div className="space-y-2">
              <Label htmlFor="name">Your name</Label>
              <Input id="name" autoComplete="given-name" placeholder="Enter your name"
                value={name} disabled={pending} onChange={(event) => setName(event.target.value)} />
            </div>
            <Button type="submit" className="w-full" disabled={pending || !name.trim()}>
              {pending ? "Greeting..." : "Say hello"}
            </Button>
            <p aria-live="polite" className="min-h-10 text-sm text-muted-foreground">{message}</p>
            {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

export default App;

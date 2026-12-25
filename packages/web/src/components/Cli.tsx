export default function Cli() {
  return (
    <section className="cli" id="cli">
      <div className="wrap">
        <h2>Inside the TUI</h2>
        <p className="cli-sub">Everything is a command. The transcript lives in terminal scrollback — tmux scroll is the only scroll.</p>
        <table>
          <thead>
            <tr><th>command</th><th>does</th></tr>
          </thead>
          <tbody>
            <tr><td><code>/new &lt;course name&gt;</code></td><td>build a course right here — clarify, research, plan, author (Esc interrupts, re-run resumes)</td></tr>
            <tr><td><code>/tree</code></td><td>rewind a session to any earlier turn — the coach forgets what came after</td></tr>
            <tr><td><code>/list</code></td><td>browse the modules in the current course</td></tr>
            <tr><td><code>/provider</code></td><td>show the resolved LLM provider (never the key)</td></tr>
            <tr><td><code>lyceum [module]</code></td><td>open the TUI home, or jump straight into a module session</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

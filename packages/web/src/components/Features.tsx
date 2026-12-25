export default function Features() {
  return (
    <section className="features" id="how">
      <div className="wrap">
        <h2>What you get</h2>
        <div className="grid">
          <article>
            <h3>▸ Socratic, not spoon-fed</h3>
            <p>Smaller questions, hints, and one nudge at a time. The coach makes you predict the output before it runs anything.</p>
          </article>
          <article>
            <h3>▸ Spoiler-proof by construction</h3>
            <p><code>solutions/</code> and <code>project/solution.js</code> are blocked in the model's <em>tools</em>, not just the prompt. The coach physically cannot read them.</p>
          </article>
          <article>
            <h3>▸ Your tests are the referee</h3>
            <p><code>run_tests</code> is the only grader. Test output is relayed verbatim — no model judgement, no leniency.</p>
          </article>
          <article>
            <h3>▸ Every session resumes</h3>
            <p>Conversations live in <code>session/&lt;module&gt;.json</code> and re-seed the coach, so a follow-up tomorrow still carries context.</p>
          </article>
          <article>
            <h3>▸ Any model you like</h3>
            <p>OpenAI-compatible endpoints, OpenRouter, or Ollama — via env vars or a small config file. Provider-agnostic by design.</p>
          </article>
          <article>
            <h3>▸ Courses, generated whole</h3>
            <p><code>/new make a docker course</code> inside the TUI clarifies, researches, plans, and authors every module — checkpointed, resumable, verified.</p>
          </article>
        </div>
      </div>
    </section>
  );
}

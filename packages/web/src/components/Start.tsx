export default function Start() {
  return (
    <section className="start" id="start">
      <div className="wrap">
        <h2>Start in three commands</h2>
        <ol className="steps">
          <li>
            <span className="step-n">1</span>
            <div>
              <p>Install the tutor (requires <a href="https://bun.sh" rel="noopener">Bun</a> ≥ 1.3.14):</p>
              <pre><code>npm install -g @androff/tutor-ai</code></pre>
            </div>
          </li>
          <li>
            <span className="step-n">2</span>
            <div>
              <p>Make a folder and step into it — lyceum builds wherever you are:</p>
              <pre><code>{"mkdir my-docker-course && cd my-docker-course"}</code></pre>
            </div>
          </li>
          <li>
            <span className="step-n">3</span>
            <div>
              <p>Open lyceum, then build the course from inside:</p>
              <pre><code>{"lyceum\n# then, inside:\n/new make a docker course"}</code></pre>
            </div>
          </li>
        </ol>
      </div>
    </section>
  );
}

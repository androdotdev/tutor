import bulb from "../art/bulb.webp";
import mic from "../art/mic.webp";
import pass from "../art/pass.webp";

export default function Features() {
  return (
    <section id="how" tabIndex={-1} className="wrap block">
      <div className="eyebrow">How it works</div>
      <h2>From a question to working code.</h2>
      <div className="columns">
        <article>
          <img src={bulb} width="74" height="74" alt="" />
          <h3>Choose your topic</h3>
          <p>
            Tell Lyceum what you want to learn. It asks about your experience
            and builds a course one module at a time.
          </p>
        </article>
        <article>
          <img src={mic} width="74" height="74" alt="" />
          <h3>Talk it through</h3>
          <p>
            Type or ask in Hinglish. Sarvam Saaras transcribes your question and
            Bulbul reads the tutor’s hint aloud when voice is enabled.
          </p>
        </article>
        <article>
          <img src={pass} width="74" height="74" alt="" />
          <h3>Check your prediction</h3>
          <p>
            Edit the exercise in your own editor. Ask the tutor to run the
            module’s tests, then explain why the change worked.
          </p>
        </article>
      </div>
    </section>
  );
}

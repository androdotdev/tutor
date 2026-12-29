import { useState } from "react";
import { ArrowUpRight, RotateCcw } from "lucide-react";
import mascot from "../../../../assets/lyceum.svg";

const hints = {
  "app.get": "Which HTTP method does this register? Compare it with the method in the failing test.",
  "app.post": "What two arguments would you expect the test to find when it inspects this call?",
  "app.use": "Middleware can see a POST request. Does that mean it registers a route specifically for POST?",
};

export default function Exercise() {
  const [choice, setChoice] = useState<keyof typeof hints | null>(null);
  return (
    <section id="lesson" className="lesson">
      <div className="wrap split">
        <div>
          <div className="eyebrow">Mini lesson · Express.js</div>
          <h2>The missing route</h2>
          <p>
            Your app starts, but a test for a POST route fails. It expected one route registration and found zero.
          </p>
          <a className="full-lesson" href="https://sarvam-web.vercel.app/learn">
            Open the full exercise <ArrowUpRight />
          </a>
        </div>
        <div className="interaction">
          <div className="prompt">
            <img src={mascot} alt="" width="48" height="48" />
            <strong>Which call would you check first?</strong>
          </div>
          <div className="options">
            {(Object.keys(hints) as (keyof typeof hints)[]).map((method) => (
              <button
                key={method}
                aria-pressed={choice === method}
                onClick={() => setChoice(method)}
              >
                {method}
              </button>
            ))}
            {choice && (
              <button aria-label="Reset lesson" onClick={() => setChoice(null)}>
                <RotateCcw />
              </button>
            )}
          </div>
          <p aria-live="polite">
            {choice ? hints[choice] : "Pick a method for a follow-up question."}
          </p>
        </div>
      </div>
    </section>
  );
}

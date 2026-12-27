import { ArrowDown, AudioLines, Terminal } from "lucide-react";
import mascot from "../../../../assets/lyceum.svg";
import { CopyCommand } from "./Start";

export default function Hero() {
  return (
    <section className="wrap hero">
      <div>
        <div className="eyebrow">
          <Terminal /> Open-source coding tutor
        </div>
        <h1>
          Learn to code
          <br />
          <em>
            out loud.
            <svg viewBox="0 0 390 24" aria-hidden="true">
              <path d="M4 20Q132 -3 384 10Q194 7 58 22" />
            </svg>
          </em>
        </h1>
        <p>
          Talk through a bug with a tutor that asks questions. Predict what your
          code will do, then run the tests to find out.
        </p>
        <div className="cta">
          <CopyCommand command="bun install -g @androff/tutor-ai" />
        </div>
        <a className="link" href="#start">
          Set up your first course <ArrowDown />
        </a>
      </div>
      <div className="art" aria-hidden="true">
        <svg className="sketch" viewBox="0 0 500 480">
          <path d="M90 242q-25-4-42 4m42-25-47-15m54-4-26-27M386 310q70 12 59 62t-77 4q-31-25 12-33c41 0 11 87-87 85m18-16-19 16 22 12" />
          <path
            className="star"
            d="M424 140q0 35 32 37-31 4-32 37-5-31-31-36 29-5 31-38ZM89 352q0 21 21 24-20 1-21 23-4-21-21-23 19-4 21-24Z"
          />
        </svg>
        <img src={mascot} width="340" height="340" alt="" />
        <span>
          <AudioLines /> What did you try?
        </span>
      </div>
    </section>
  );
}

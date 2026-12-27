import { Plus } from "lucide-react";
import { repo } from "./Nav";

export default function Cli() {
  return (
    <section id="cli" className="wrap block split">
      <h2>Good to know</h2>
      <div>
        <details>
          <summary>
            Can I stay in the terminal?
            <Plus />
          </summary>
          <p>
            Yes. Type <code>/list</code> to find a module ID. From your shell,
            run <code>lyceum &lt;module&gt;</code> with that ID. Use{" "}
            <code>/resume</code> on the home screen to build the next module.
          </p>
        </details>
        <details>
          <summary>
            How do I enable voice?
            <Plus />
          </summary>
          <p>
            Set <code>SARVAM_API_KEY</code> before launching Lyceum. Use the mic
            and Speak replies in the browser, or run <code>lyceum --voice</code>{" "}
            and press Ctrl+R to start and stop recording.
          </p>
        </details>
        <details>
          <summary>
            Where does my work go?
            <Plus />
          </summary>
          <p>
            Exercises and session history live in your course folder. Chat
            context goes to your chosen model provider. Voice features send
            audio or reply text to Sarvam. See the{" "}
            <a href={repo + "/blob/main/README.md"}>README</a> for details.
          </p>
        </details>
      </div>
    </section>
  );
}

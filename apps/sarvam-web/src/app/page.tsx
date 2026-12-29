import Link from "next/link";
import { ArrowRight, ArrowUpRight, AudioLines } from "lucide-react";
import Showreel from "../components/Showreel";
import "./home.css";

const repo = "https://github.com/androdotdev/tutor";
const steps = [
  ["mic", "Ask out loud", "Speak in Hinglish or type your question. Hear a hint from your mentor."],
  ["bulb", "Make a prediction", "What will your code do? Write down your guess before running the tests."],
  ["pass", "Test your idea", "Edit the code in your browser. Run the tests and talk through what changed."],
];

export default function Home() {
  return <main className="home">
    <nav aria-label="Main">
      <Link className="brand" href="/"><img src="/lyceum.svg" width="44" height="44" alt="" />lyceum</Link>
      <a href="#how">How it works</a>
      <a href={repo}>GitHub <ArrowUpRight/></a>
      <Link href="/learn">Try demo <ArrowRight/></Link>
    </nav>
    <section className="intro" aria-labelledby="headline">
      <div className="copy">
        <p className="eyebrow"><AudioLines/> Interactive Express.js demo</p>
        <h1 id="headline">Learn to code<br/>with a personal<br/><em>AI mentor.</em></h1>
        <p className="pitch">Talk through a bug in Hinglish, get a hint, and fix it yourself in a hands-on Express.js lesson.</p>
        <div className="actions">
          <Link className="start" href="/learn">Start the demo <ArrowRight/></Link>
          <Showreel/>
        </div>
        <p className="fine">No sign-up needed · Daily limits on chat and voice</p>
      </div>
      <picture className="miniature">
        <source media="(prefers-reduced-motion: no-preference)" srcSet="/clay/hello.webp" />
        <img src="/clay/mentor.webp" width="1200" height="1104" fetchPriority="high"
          alt="Lyceum’s clay mentor waving at a laptop beside a microphone and a stack of books" />
      </picture>
    </section>
    <section id="how" tabIndex={-1} aria-label="How it works">
      {steps.map(([asset, title, description]) => <article key={asset}>
        <img width="80" height="80" src={`/clay/${asset}.webp`} alt="" />
        <div><h2>{title}</h2><p>{description}</p></div>
      </article>)}
    </section>
    <footer>
      <a href={repo+"#quickstart"}>Build your own course locally <ArrowUpRight/></a>
      <p>Powered by Sarvam 105B, Saaras, Bulbul and Mayura</p>
    </footer>
  </main>;
}

import Link from "next/link";
import { ArrowRight, ArrowUpRight, AudioLines, Braces, FlaskConical } from "lucide-react";
import TutorModel from "../components/TutorModel";
import Showreel from "../components/Showreel";
import "./home.css";

export default function Home(){
  return <main className="home">
    <nav aria-label="Main">
      <a className="brand" href="/"><img src="/lyceum.svg" width="46" height="46" alt="" />lyceum</a>
      <a href="https://github.com/androdotdev/tutor">GitHub <ArrowUpRight/></a>
      <Link href="/learn">Try demo <ArrowRight/></Link>
    </nav>
    <Showreel/>
    <section className="intro" id="lesson">
      <div>
        <p className="eyebrow"><AudioLines/> Interactive demo · Express.js</p>
        <h1>Learn to code<br/><em>out loud.</em></h1>
        <p className="pitch">Try one Express.js lesson with Lyceum, a voice tutor for coding. Ask in Hinglish, predict what your code will do, then run the tests.</p>
        <Link className="start" href="/learn">Start the demo <ArrowRight/></Link>
        <p className="fine">No signup · Daily limits on chat and voice</p>
      </div>
      <TutorModel/>
    </section>
    <section className="steps" aria-label="How it works">
      <article><AudioLines/><h2>Ask in your own words</h2><p>Speak or type a question. Get a hint you can try right away.</p></article>
      <article><Braces/><h2>Make a prediction</h2><p>What will your function return? Explain your guess, then edit the exercise.</p></article>
      <article><FlaskConical/><h2>Test your idea</h2><p>Run the tests in your browser. Share a failure with the tutor to work through it.</p></article>
    </section>
    <footer>
      <p>Want to build your own courses? <a href="https://github.com/androdotdev/tutor#quickstart">Run Lyceum locally <ArrowUpRight/></a></p>
      <p>Powered by Sarvam 105B, Saaras, Bulbul v4 Flash and Mayura</p>
    </footer>
  </main>;
}

import Nav from "./components/Nav";
import Hero from "./components/Hero";
import Exercise from "./components/Exercise";
import Features from "./components/Features";
import Start from "./components/Start";
import Cli from "./components/Cli";
import Footer from "./components/Footer";

export default function App() {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Nav />
      <main id="main">
        <Hero />
        <Exercise />
        <Features />
        <Start />
        <Cli />
      </main>
      <Footer />
    </>
  );
}

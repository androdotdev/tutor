import Nav from "./components/Nav";
import Hero from "./components/Hero";
import Terminal from "./components/Terminal";
import Features from "./components/Features";
import Start from "./components/Start";
import Cli from "./components/Cli";
import Footer from "./components/Footer";

export default function App() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Terminal />
        <Features />
        <Start />
        <Cli />
      </main>
      <Footer />
    </>
  );
}

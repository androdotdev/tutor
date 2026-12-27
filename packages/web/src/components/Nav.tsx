import { ArrowUpRight } from "lucide-react";
import mascot from "../../../../assets/lyceum.svg";

export const repo = "https://github.com/androdotdev/tutor";

export function Brand() {
  return (
    <a className="brand" href="#top">
      <img src={mascot} width="46" height="46" alt="" />
      lyceum
    </a>
  );
}

export default function Nav() {
  return (
    <header id="top" className="wrap">
      <Brand />
      <nav aria-label="Main">
        <a href="#lesson">Try a lesson</a>
        <a href="#how">How it works</a>
        <a href="#start">Quickstart</a>
        <a href={repo}>
          GitHub <ArrowUpRight />
        </a>
      </nav>
    </header>
  );
}

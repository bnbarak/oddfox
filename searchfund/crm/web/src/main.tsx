import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Route, Routes } from "react-router";
import Firm from "./Firm.tsx";
import Firms from "./Firms.tsx";
import Mail from "./Mail.tsx";
import Pipeline from "./Pipeline.tsx";
import Queue from "./Queue.tsx";
import "./style.css";

function App() {
  return (
    <div className="app">
      <nav>
        <span className="brand">Oddfox</span>
        <NavLink to="/" end>Pipeline</NavLink>
        <NavLink to="/firms">Firms</NavLink>
        <NavLink to="/queue">Outreach</NavLink>
        <NavLink to="/mail">Mail</NavLink>
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<Pipeline />} />
          <Route path="/firms" element={<Firms />} />
          <Route path="/firms/:name" element={<Firm />} />
          <Route path="/queue" element={<Queue />} />
          <Route path="/mail" element={<Mail />} />
          <Route path="/mail/:with" element={<Mail />} />
        </Routes>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<BrowserRouter><App /></BrowserRouter>);

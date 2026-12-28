import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Home from "./pages/Home";

const Narration = lazy(() => import("./pages/Narration"));
const Podcast = lazy(() => import("./pages/Podcast"));
const Agent = lazy(() => import("./pages/Agent"));
const Music = lazy(() => import("./pages/Music"));
const Studio = lazy(() => import("./pages/AudioEditor"));
const History = lazy(() => import("./pages/History"));
const Settings = lazy(() => import("./pages/Settings"));
const AuthPage = lazy(() => import("./pages/Auth"));
const Admin = lazy(() => import("./pages/Admin"));
const Updates = lazy(() => import("./pages/Updates"));
const Contact = lazy(() => import("./pages/Contact"));
const About = lazy(() => import("./pages/About"));

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/agent" element={<Agent />} />
        <Route path="/narration" element={<Narration />} />
        <Route path="/podcast" element={<Podcast />} />
        <Route path="/music" element={<Music />} />
        <Route path="/editor" element={<Studio />} />
        <Route path="/history" element={<History />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/updates" element={<Updates />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/about" element={<About />} />
        <Route path="*" element={<Home />} />
      </Route>
    </Routes>
  );
}

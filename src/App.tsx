import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Home from "./pages/Home";
// העמודים הציבוריים נטענים מיד, כדי שהתוכן שכבר מוצג מהקובץ הסטטי לא יתחלף לרגע בסימן טעינה.
import About from "./pages/About";
import KeysGuide from "./pages/KeysGuide";
import NotFound from "./pages/NotFound";
import ServicePage, { ServicesHub } from "./pages/services/Services";

const Narration = lazy(() => import("./pages/Narration"));
const Podcast = lazy(() => import("./pages/Podcast"));
const Agent = lazy(() => import("./pages/Agent"));
const Music = lazy(() => import("./pages/Music"));
const Studio = lazy(() => import("./pages/AudioEditor"));
const History = lazy(() => import("./pages/History"));
const Settings = lazy(() => import("./pages/Settings"));
const Tools = lazy(() => import("./pages/Tools"));
const Story = lazy(() => import("./pages/Story"));
const Voices = lazy(() => import("./pages/Voices"));
const Mix = lazy(() => import("./pages/Mix"));
const Cover = lazy(() => import("./pages/Cover"));
const Phone = lazy(() => import("./pages/Phone"));
const AuthPage = lazy(() => import("./pages/Auth"));
const Admin = lazy(() => import("./pages/Admin"));
const Updates = lazy(() => import("./pages/Updates"));
const Contact = lazy(() => import("./pages/Contact"));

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
        <Route path="/settings/:category" element={<Settings />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/story" element={<Story />} />
        <Route path="/voices" element={<Voices />} />
        <Route path="/mix" element={<Mix />} />
        <Route path="/cover" element={<Cover />} />
        <Route path="/phone" element={<Phone />} />
        <Route path="/guide/keys" element={<KeysGuide />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/updates" element={<Updates />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/services" element={<ServicesHub />} />
        <Route path="/services/:service" element={<ServicePage />} />
        <Route path="/about" element={<About />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

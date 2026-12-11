import { TunakoApp, TunakoBar } from '@tunako-poc/web';
import { BrowserRouter, Route, Routes, useParams } from 'react-router';
import { TaskDetail } from './detail';
import { TaskList } from './list';

function Workspace() {
  const { urn } = useParams();
  return (
    <div className="tk-page">
      <TunakoBar />
      <main className="tasks">
        <TaskList selectedUrn={urn} />
        <TaskDetail urn={urn} />
      </main>
    </div>
  );
}

export function App() {
  return (
    <TunakoApp>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Workspace />} />
          {/* The object URL every Tunako app serves: /r/<urn>. */}
          <Route path="/r/:urn" element={<Workspace />} />
          <Route path="*" element={<Workspace />} />
        </Routes>
      </BrowserRouter>
    </TunakoApp>
  );
}

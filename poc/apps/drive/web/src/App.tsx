import { TunakoApp, TunakoBar } from '@tunako-poc/web';
import { BrowserRouter, Route, Routes, useMatch, useNavigate, useParams } from 'react-router';
import { useDirectory, useFiles } from './api';
import { FileDetail } from './FileDetail';
import { FileList } from './FileList';
import { NewFile } from './NewFile';

function Workspace() {
  const { urn } = useParams();
  const navigate = useNavigate();
  const files = useFiles();
  const directory = useDirectory();
  const creating = useMatch('/new') !== null;

  return (
    <div className="tk-page">
      <TunakoBar />
      <div className="dr-shell">
        <aside className="dr-side">
          <div className="dr-side__head">
            <h1 className="dr-side__title">Files</h1>
            <button type="button" className="tk-btn tk-btn--primary" onClick={() => navigate('/new')}>
              New file
            </button>
          </div>
          <FileList
            files={files.data}
            people={directory.data}
            loading={files.isPending}
            error={files.isError}
          />
        </aside>
        <main className="dr-main" id="main">
          {creating ? (
            <NewFile onCancel={() => navigate('/')} />
          ) : urn ? (
            <FileDetail key={urn} urn={urn} people={directory.data} />
          ) : (
            <div className="dr-pane dr-empty">
              <h2 className="dr-title">Select a file</h2>
              <p className="tk-muted">Pick a file on the left, or create a new one.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <TunakoApp>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Workspace />} />
          <Route path="/new" element={<Workspace />} />
          <Route path="/r/:urn" element={<Workspace />} />
          <Route path="*" element={<Workspace />} />
        </Routes>
      </BrowserRouter>
    </TunakoApp>
  );
}

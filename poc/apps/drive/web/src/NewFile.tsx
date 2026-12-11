import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, useApi } from '@tunako-poc/web';
import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { DriveFile } from './api';

const MAX_BYTES = 1024 * 1024;

export function NewFile({ onCancel }: { onCancel: () => void }) {
  const drive = useApi('drive');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const nameId = useId();
  const textId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [content, setContent] = useState('');
  const [mimeType, setMimeType] = useState<'text/plain' | 'text/markdown'>('text/plain');
  const [problem, setProblem] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => drive.post<DriveFile>('/api/files', { name: name.trim(), content, mimeType }),
    onSuccess: async (file) => {
      await qc.invalidateQueries({ queryKey: ['files'] });
      navigate(`/r/${file.urn}`);
    },
    onError: (e) =>
      setProblem(e instanceof ApiError ? messageOf(e) : 'The file could not be saved. Try again.'),
  });

  const fromDisk = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.txt') && !lower.endsWith('.md')) {
      setProblem('Only .txt and .md files can be uploaded.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setProblem('A file may be at most 1 MB.');
      return;
    }
    setContent(await file.text());
    setName(file.name);
    setMimeType(lower.endsWith('.md') ? 'text/markdown' : 'text/plain');
  };

  return (
    <form
      className="dr-pane dr-form"
      aria-labelledby="dr-new-title"
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(null);
        if (!name.trim()) return setProblem('Give the file a name.');
        create.mutate();
      }}
    >
      <h1 id="dr-new-title" className="dr-title">
        New file
      </h1>
      <div className="dr-field">
        <label htmlFor={nameId}>Name</label>
        <input
          id={nameId}
          className="tk-input"
          value={name}
          maxLength={200}
          placeholder="Budget 2027.md"
          onChange={(e) => {
            const v = e.target.value;
            setName(v);
            if (v.toLowerCase().endsWith('.md')) setMimeType('text/markdown');
            else if (v.toLowerCase().endsWith('.txt')) setMimeType('text/plain');
          }}
          required
        />
      </div>
      <div className="dr-field">
        <label htmlFor={textId}>Text</label>
        <textarea
          id={textId}
          className="tk-input dr-textarea"
          value={content}
          rows={12}
          onChange={(e) => setContent(e.target.value)}
        />
      </div>
      <div className="dr-actions">
        <input
          ref={picker}
          type="file"
          accept=".txt,.md,text/plain,text/markdown"
          className="tk-sr-only"
          aria-label="Choose a .txt or .md file from your computer"
          tabIndex={-1}
          onChange={(e) => {
            void fromDisk(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button type="button" className="tk-btn" onClick={() => picker.current?.click()}>
          Choose a file
        </button>
        <span className="tk-muted dr-hint">.txt or .md, up to 1 MB</span>
        <span className="dr-spacer" />
        <button type="button" className="tk-btn tk-btn--ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="tk-btn tk-btn--primary" disabled={create.isPending}>
          {create.isPending ? 'Saving...' : 'Save file'}
        </button>
      </div>
      {problem ? (
        <p className="tk-error" role="alert">
          {problem}
        </p>
      ) : null}
    </form>
  );
}

function messageOf(e: ApiError): string {
  const b = e.body as { message?: string | string[] } | undefined;
  const m = Array.isArray(b?.message) ? b.message.join(', ') : b?.message;
  return m ?? `The file could not be saved (${e.status}).`;
}

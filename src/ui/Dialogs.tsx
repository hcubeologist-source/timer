import { useEffect, useState, type FormEvent } from 'react';
import type { App, Dialog } from '../app';
import { averageText, droppedSolves } from '../core/averageText';
import { count } from '../core/count';
import { EVENT_IDS, eventInfo, EVENTS, GROUPS, type EventId } from '../core/events';
import type { ImportedSession } from '../core/files';
import { formatScore, formatSolve } from '../core/score';
import { averageName } from '../core/stats';
import { parseResult, typedHint } from '../core/typed';
import type { Session, Solve } from '../core/types';
import { DialogBox, IconButton } from './Controls';
import { EventIcon, Icon } from './Icon';
import { loadPictures } from './puzzlePicture';
import { ScrambleImage } from './Scramble';
import { useAppState, useCopy } from './useApp';

export function Dialogs({ app }: { app: App }) {
  const { dialog } = useAppState(app);
  if (!dialog) return null;
  return <Content app={app} dialog={dialog} />;
}

function Content({ app, dialog }: { app: App; dialog: Dialog }) {
  const { solves } = useAppState(app);
  const close = () => app.open(null);
  switch (dialog.type) {
    case 'event':
      return (
        <DialogBox title="Event" onClose={close}>
          <EventPicker app={app} />
        </DialogBox>
      );
    case 'session':
      return (
        <DialogBox title="Sessions" onClose={close}>
          <Sessions app={app} />
        </DialogBox>
      );
    case 'clear':
      return (
        <DialogBox title={dialog.keep ? 'Clear session' : 'Delete session'} onClose={close}>
          <ClearSession app={app} session={dialog.session} keep={dialog.keep} />
        </DialogBox>
      );
    case 'import':
      return (
        <DialogBox title="Import from csTimer" onClose={close}>
          <Import app={app} sessions={dialog.sessions} />
        </DialogBox>
      );
    case 'shortcuts':
      return (
        <DialogBox title="Keyboard shortcuts" onClose={close}>
          <Shortcuts />
        </DialogBox>
      );
    case 'solve': {
      const solve = solves.find((s) => s.id === dialog.id);
      if (!solve) return null;
      return (
        <DialogBox title={eventInfo(solve.event).name} onClose={close}>
          <SolveDetails app={app} solve={solve} key={solve.id} />
        </DialogBox>
      );
    }
    case 'average':
      return (
        <DialogBox title={averageName(dialog.size)} onClose={close}>
          <AverageDetails app={app} size={dialog.size} end={dialog.end} />
        </DialogBox>
      );
  }
}

function EventPicker({ app }: { app: App }) {
  const { event } = useAppState(app);
  useEffect(() => void loadPictures().catch(() => {}), []);
  return (
    <div className="events">
      {GROUPS.map((group) => (
        <section key={group}>
          <h3>{group}</h3>
          <div>
            {EVENT_IDS.filter((id) => EVENTS[id].group === group).map((id) => (
              <button
                key={id}
                aria-pressed={id === event}
                onClick={() => {
                  app.setEvent(id);
                  app.open(null);
                }}
              >
                <EventIcon event={id} />
                {EVENTS[id].name}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Sessions({ app }: { app: App }) {
  const { event, solves, sessionId } = useAppState(app);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    void app.addSession(name.trim());
    app.open(null);
  };
  const rename = (e: FormEvent, session: Session) => {
    e.preventDefault();
    if (editing?.name.trim()) void app.renameSession(session, editing.name.trim());
    setEditing(null);
  };
  return (
    <>
      <ul className="sessions">
        {app.sessionsOf(event).map((session) => {
          const size = solves.filter((solve) => solve.session === session.id).length;
          return (
            <li key={session.id}>
              {editing?.id === session.id ? (
                <form onSubmit={(e) => rename(e, session)}>
                  <input
                    aria-label="Session name"
                    value={editing.name}
                    maxLength={60}
                    autoFocus
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setEditing({ id: session.id, name: e.target.value })}
                  />
                  <button className="primary">Save</button>
                </form>
              ) : (
                <>
                  <button
                    className="pick"
                    aria-pressed={session.id === sessionId}
                    onClick={() => {
                      app.openSession(session.id);
                      app.open(null);
                    }}
                  >
                    {session.name} <span className="muted">{size.toLocaleString()}</span>
                  </button>
                  <IconButton icon="edit" label={`Rename ${session.name}`} onClick={() => setEditing(session)} />
                  <IconButton
                    icon="trash"
                    label={session.id === event ? `Clear ${session.name}` : `Delete ${session.name}`}
                    disabled={session.id === event && size === 0}
                    onClick={() => app.open({ type: 'clear', session, keep: session.id === event })}
                  />
                </>
              )}
            </li>
          );
        })}
      </ul>
      <form className="row" onSubmit={add}>
        <input
          className="grow"
          aria-label="New session name"
          placeholder={`New ${eventInfo(event).name} session`}
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="primary" disabled={!name.trim()}>
          Add
        </button>
      </form>
    </>
  );
}

function ClearSession({ app, session, keep }: { app: App; session: Session; keep: boolean }) {
  const { solves } = useAppState(app);
  const size = count(solves.filter((solve) => solve.session === session.id).length, 'solve');
  return (
    <>
      <p>
        {keep ? (
          <>
            Delete all <b>{size}</b> in <b>{session.name}</b>? The session itself stays.
          </>
        ) : (
          <>
            Delete <b>{session.name}</b> and its <b>{size}</b>?
          </>
        )}
      </p>
      <div className="row">
        <button
          className="danger filled"
          onClick={() => {
            app.open(null);
            void app.clearSession(session, keep);
          }}
        >
          {keep ? `Clear ${size}` : 'Delete session'}
        </button>
        <button onClick={() => app.open(null)}>Cancel</button>
      </div>
    </>
  );
}

const SOURCES: Record<Solve['source'], string> = {
  keyboard: 'Keyboard',
  touch: 'Touch',
  'four-key': 'Four keys',
  'smart-cube': 'Smart cube',
  'gan-timer': 'GAN timer',
  'qiyi-timer': 'QiYi timer',
  typed: 'Typed in',
  csTimer: 'csTimer',
};

function SolveDetails({ app, solve }: { app: App; solve: Solve }) {
  const { kind } = eventInfo(solve.event);
  const initial = formatSolve({ ...solve, penalty: 0 });
  const [result, setResult] = useState(initial);
  const [comment, setComment] = useState(solve.comment ?? '');
  const [copied, copy] = useCopy();
  const parsed = parseResult(solve.event, result);
  const saveResult = () => {
    if (result === initial || !parsed) return setResult(initial);
    app.edit(solve, { ...parsed, penalty: parsed.penalty || solve.penalty });
  };
  const saveComment = () => {
    if (comment.trim() !== (solve.comment ?? '')) app.edit(solve, { comment: comment.trim() || undefined });
  };
  return (
    <div className="solve-details">
      <p className="big">{formatSolve(solve)}</p>
      <div className="segments" role="group" aria-label="Penalty">
        {([[0, 'No penalty'], [2000, '+2'], ['dnf', 'DNF']] as const)
          .filter(([penalty]) => kind === 'time' || penalty !== 2000)
          .map(([penalty, label]) => (
            <button key={label} aria-pressed={solve.penalty === penalty} onClick={() => app.edit(solve, { penalty })}>
              {label}
            </button>
          ))}
      </div>
      <label>
        Result, without penalty
        <input
          value={result}
          aria-invalid={!parsed}
          onChange={(e) => setResult(e.target.value)}
          onBlur={saveResult}
          onKeyDown={(e) => e.key === 'Enter' && saveResult()}
        />
        {!parsed && <span className="error">Try {typedHint(solve.event)}</span>}
      </label>
      <label>
        Note
        <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} onBlur={saveComment} />
      </label>
      {solve.scramble && (
        <div className="solve-scramble">
          <p>{solve.scramble}</p>
          {kind !== 'multi' && <ScrambleImage event={solve.event} scramble={solve.scramble} />}
        </div>
      )}
      <p className="muted">
        {new Date(solve.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })},{' '}
        {SOURCES[solve.source].toLowerCase() === 'cstimer' ? 'from csTimer' : `timed by ${SOURCES[solve.source]}`}
      </p>
      <div className="row">
        <button onClick={() => copy(`${formatSolve(solve)}   ${solve.scramble}`)}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button
          className="danger"
          onClick={() => {
            app.open(null);
            void app.remove(solve);
          }}
        >
          Delete
        </button>
      </div>
    </div>
  );
}

function AverageDetails({ app, size, end }: { app: App; size: number; end: number }) {
  const { solves, summary } = app.session;
  const [copied, copy] = useCopy();
  const { event } = useAppState(app);
  const used = solves.slice(end - size + 1, end + 1);
  if (used.length < size) return <p className="muted">Some of these solves were deleted.</p>;
  const result = summary.averages.find((line) => line.size === size)?.series[end] ?? null;
  const dropped = droppedSolves(used);
  return (
    <div className="solve-details">
      <p className="big">{formatScore(result, eventInfo(event).kind, true)}</p>
      <ol className="average-solves" start={end - size + 2}>
        {used.map((solve, i) => (
          <li key={solve.id} data-dropped={dropped.has(solve)}>
            <span className="muted">{end - size + 2 + i}</span>
            <button onClick={() => app.open({ type: 'solve', id: solve.id })}>
              {dropped.has(solve) ? `(${formatSolve(solve)})` : formatSolve(solve)}
            </button>
            <span className="muted">{solve.scramble}</span>
          </li>
        ))}
      </ol>
      <div className="row">
        <button className="primary" onClick={() => copy(averageText(used, result))}>
          <Icon name={copied ? 'check' : 'copy'} /> {copied ? 'Copied' : 'Copy with scrambles'}
        </button>
      </div>
    </div>
  );
}

function Import({ app, sessions }: { app: App; sessions: ImportedSession[] }) {
  const [choices, setChoices] = useState<(EventId | '')[]>(() => sessions.map((session) => session.event ?? ''));
  const chosen = sessions.flatMap((from, i) => (choices[i] ? [{ from, event: choices[i] }] : []));
  const total = chosen.reduce((sum, { from }) => sum + from.solves.length, 0);
  const skipped = sessions.reduce((sum, session) => sum + session.skipped, 0);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void app.importSessions(chosen);
      }}
    >
      <p className="muted">Check the event for each session. The file does not always say.</p>
      <ul className="import">
        {sessions.map((session, i) => (
          <li key={i}>
            <label htmlFor={`import-${i}`}>
              {session.name ?? 'This file'} <span className="muted">{count(session.solves.length, 'solve')}</span>
            </label>
            <select
              id={`import-${i}`}
              value={choices[i]}
              onChange={(e) => setChoices(choices.map((old, j) => (i === j ? (e.target.value as EventId | '') : old)))}
            >
              <option value="">Leave out</option>
              {EVENT_IDS.map((id) => (
                <option key={id} value={id}>
                  {EVENTS[id].name}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {skipped > 0 && <p className="muted">{count(skipped, 'result')} could not be read and will be left out.</p>}
      <div className="row">
        <button className="primary" disabled={total === 0}>
          Import {count(total, 'solve')}
        </button>
      </div>
    </form>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Space', 'Hold, then let go to start'],
  ['Any key', 'Stop'],
  ['Esc', 'Cancel a solve or inspection'],
  ['N', 'Next scramble'],
  ['P', 'Previous scramble'],
  ['2', '+2 on the last solve'],
  ['D', 'DNF on the last solve'],
  ['Backspace', 'Delete the last solve'],
  ['Ctrl Z', 'Undo a delete or import'],
  ['E', 'Change event'],
  ['S', 'Change session'],
  ['?', 'Show this list'],
];

const Shortcuts = () => (
  <dl className="shortcuts">
    {SHORTCUTS.map(([key, action]) => (
      <div key={key}>
        <dt>
          <kbd>{key}</kbd>
        </dt>
        <dd>{action}</dd>
      </div>
    ))}
  </dl>
);

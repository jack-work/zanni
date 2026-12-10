import type { ReactNode } from "react";
import { useAtomValue } from "jotai";
import { queueLinkAtom } from "./issues-state";
import { isObject, type Json } from "figaro-forms";
import { Swatch } from "./issue-tree-view";
import { CHILDREN_CAP, FOREST_CAP, type Forest, type IssueNode } from "./issue-tree";
import { PROBLEM_WORD, labelOf, pathOf, statusOf } from "./issue-words";

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="og-fact" data-field={name}>
      <dt>{name.replace(/_/g, " ")}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Leaf({ value }: { value: Json }) {
  if (typeof value === "string") return <span className="oi-leaf-text">{value}</span>;
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) {
    return (
      <ul className="oi-leaf-list">
        {(value as readonly string[]).map((v, i) => (
          <li key={i}>{v}</li>
        ))}
      </ul>
    );
  }
  return (
    <pre className="oi-leaf-json">
      {isObject(value) || Array.isArray(value) ? JSON.stringify(value, null, 2) : String(value)}
    </pre>
  );
}

function FormLink({
  form,
  forest,
  onOpen,
}: {
  form: string;
  forest: Forest;
  onOpen: (key: string) => void;
}) {
  const node = forest.byKey.get(form);
  if (!node) return <code className="oi-code">{form}</code>;
  return (
    <button type="button" className="ord-pointer" onClick={() => onOpen(node.key)}>
      <Swatch status={statusOf(node)} /> {node.summary || labelOf(node) || form}
    </button>
  );
}

function FormLinks({
  forms,
  forest,
  onOpen,
  field,
}: {
  forms: readonly string[];
  forest: Forest;
  onOpen: (key: string) => void;
  field: string;
}) {
  return (
    <ul className="og-list" data-field={field}>
      {forms.map((f) => (
        <li key={f}>
          <FormLink form={f} forest={forest} onOpen={onOpen} />
        </li>
      ))}
    </ul>
  );
}

export function IssueDetail({
  node,
  forest,
  blocks,
  onOpen,
}: {
  node: IssueNode;
  forest: Forest;
  blocks: readonly string[];
  onOpen: (key: string) => void;
}) {
  const parent = node.parent ? forest.byKey.get(node.parent) : undefined;
  const queueLink = useAtomValue(queueLinkAtom);
  const q = node.queue;
  const status = statusOf(node);
  return (
    <div className="oi-detail" data-field="detail" data-key={node.key}>
      <h2 className="og-title">{node.summary || labelOf(node) || "Issue"}</h2>
      <p className="og-sub-title">
        {pathOf(node)}
        {node.topic && " " + node.topic}
      </p>
      {node.problem && (
        <p className="og-note oi-problem" data-field="problem">
          {node.form ? node.form + ": " : ""}
          {PROBLEM_WORD[node.problem]}
        </p>
      )}
      {node.kind === "pending" && (
        <p className="og-hint" data-field="pending">
          Split, not yet created: this becomes the real issue when its form appears.
        </p>
      )}
      {node.kind === "unlinked" && (
        <p className="og-hint">This entry names no form, so it cannot be followed.</p>
      )}
      {node.dropped > 0 && (
        <p className="og-note" data-field="dropped">
          {node.dropped} more {node.dropped === 1 ? "piece is" : "pieces are"} listed than the{" "}
          {CHILDREN_CAP} shown, and not followed.
        </p>
      )}
      {node.unfunded > 0 && (
        <p className="og-note" data-field="unfunded">
          {node.unfunded} more {node.unfunded === 1 ? "piece is" : "pieces are"} listed after the
          page reached its limit of {FOREST_CAP} pieces, and not followed.
        </p>
      )}
      <dl className="og-facts">
        <Fact name="status">
          <span className="oi-status">
            <Swatch status={status} /> {status}
          </span>
          {node.reason && <span className="og-hint"> ({node.reason})</span>}
        </Fact>
        {node.number !== undefined && <Fact name="number">#{node.number}</Fact>}
        {node.owner && <Fact name="owner">{node.owner}</Fact>}
        {node.lane && (
          <Fact name="lane">
            <code className="oi-code">{node.lane}</code>
          </Fact>
        )}
        {q?.state && (
          <Fact name="queue">
            <span className="oi-status">
              <Swatch status={q.state} /> {q.state}
            </span>
            {q.stateAt && <span className="og-hint"> since {q.stateAt}</span>}
          </Fact>
        )}
        {q?.priority && <Fact name="priority">{q.priority}</Fact>}
        {q?.attention && q.attention !== "none" && <Fact name="attention">{q.attention}</Fact>}
        {q?.form && (
          <Fact name="queue_entry">
            <a className="ord-pointer" href={queueLink(q.form, q.entry)}>
              {q.entry || q.form}
            </a>
          </Fact>
        )}
        {node.assignee && <Fact name="assignee">{node.assignee}</Fact>}
        {node.prs.length > 0 && <Fact name="prs">{node.prs.map((n) => "#" + n).join(", ")}</Fact>}
        {node.delivers && <Fact name="delivers">{node.delivers}</Fact>}
        {node.form && (
          <Fact name="form">
            <code className="oi-code">{node.form}</code>
          </Fact>
        )}
        {parent && (
          <Fact name="parent">
            <button type="button" className="ord-pointer" onClick={() => onOpen(parent.key)}>
              {parent.summary || labelOf(parent) || parent.key}
            </button>
          </Fact>
        )}
        {!parent && node.parentForm && (
          <Fact name="parent form">
            <code className="oi-code">{node.parentForm}</code>
          </Fact>
        )}
      </dl>
      {node.blockedBy.length > 0 && (
        <>
          <h3 className="og-h">blocked by</h3>
          <FormLinks forms={node.blockedBy} forest={forest} onOpen={onOpen} field="blocked-by" />
        </>
      )}
      {blocks.length > 0 && (
        <>
          <h3 className="og-h">blocks</h3>
          <FormLinks forms={blocks} forest={forest} onOpen={onOpen} field="blocks" />
        </>
      )}
      {node.children.length > 0 && (
        <>
          <h3 className="og-h">pieces</h3>
          <ul className="og-list" data-field="pieces">
            {node.children.map((c) => (
              <li key={c.key}>
                <Swatch status={statusOf(c)} />{" "}
                <button type="button" className="ord-pointer" onClick={() => onOpen(c.key)}>
                  {labelOf(c)} {c.summary || "no summary"}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {node.leaf.length > 0 && (
        <>
          <h3 className="og-h">leaf</h3>
          <dl className="og-facts" data-field="leaf">
            {node.leaf.map(([name, value]) => (
              <Fact key={name} name={name}>
                <Leaf value={value} />
              </Fact>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}

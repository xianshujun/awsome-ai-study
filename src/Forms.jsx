import React, { useEffect, useRef, useState } from "react";
import { redact } from "../shared/redact.js";
import { importMaterial, updateMaterial } from "./library.js";
import { Icon } from "./Art.jsx";

export function Modal({ title, children, close }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-labelledby="dialog-title">
      <header className="between">
        <h2 id="dialog-title">{title}</h2>
        <button aria-label="关闭" className="iconbtn" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      {children}
    </dialog>
  );
}
async function requestAI(question, context) {
  const r = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      question: redact(question),
      context: redact(context),
      consent: true,
    }),
  });
  if (!r.ok)
    throw Error(
      "模型服务不可用或输入过长。请检查本机配置，也可以仅在本地整理。",
    );
  const d = await r.json();
  if (typeof d.answer !== "string" || !d.answer.trim())
    throw Error("模型没有返回有效回答。");
  return {
    explanation: redact(d.answer),
    question: redact(d.title || question),
    next: redact(d.next || ""),
  };
}
export function ImportForm({
  lib,
  initialKind,
  material,
  configured,
  submit,
  close,
}) {
  const [kind, setKind] = useState(material?.kind || initialKind),
    [title, setTitle] = useState(material?.title || ""),
    [text, setText] = useState(material?.text || ""),
    [target, setTarget] = useState(""),
    [preview, setPreview] = useState(false),
    [ai, setAi] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function loadFile(e) {
    let file = e.target.files[0];
    if (!file) return;
    if (!/\.(md|txt|markdown)$/i.test(file.name) || file.size > 64000) {
      setError("请选择小于 64 KB 的 TXT 或 Markdown 文件。");
      return;
    }
    try {
      let contents = await file.text();
      if (contents.length > 16000) throw Error();
      setText(redact(contents));
      if (!title) setTitle("新导入的学习材料");
      setError("");
    } catch {
      setError("文件读取失败或超过 16000 字，请分段导入。");
    }
  }
  function review() {
    if (!text.trim()) return;
    setTitle(redact(title.trim()) || "未命名学习材料");
    setText(redact(text.trim()));
    setPreview(true);
    setError("");
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      const suggestion =
        ai && configured
          ? await requestAI(
              "把这份材料整理为一节学习短课，说明待核实之处。",
              text,
            )
          : {};
      if (!alive.current) return;
      const data = {
        kind,
        title,
        text,
        targetId: target || undefined,
        ...suggestion,
      };
      submit((s) =>
        material
          ? updateMaterial(s, material.id, data)
          : importMaterial(s, data),
      );
    } catch (err) {
      if (alive.current) setError(err.message);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <Modal
      close={close}
      title={
        preview ? "确认脱敏预览" : material ? "更新学习材料" : "导入学习材料"
      }
    >
      <p className="muted">
        {preview
          ? "以下是将保存的内容。自动过滤不能识别所有秘密，请逐行检查。"
          : "原文不上传。先在本机过滤常见凭证，再由你确认。"}
      </p>
      {!preview ? (
        <>
          <div className="seg">
            {[
              ["source", "源资料"],
              ["chat", "学习对话"],
            ].map(([k, n]) => (
              <button
                key={k}
                disabled={!!material}
                aria-pressed={kind === k}
                className={kind === k ? "selected" : ""}
                onClick={() => setKind(k)}
              >
                {n}
              </button>
            ))}
          </div>
          <label>
            材料名称
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={100}
              placeholder="例如：我的快照笔记"
            />
          </label>
          <label>
            材料正文
            <textarea
              rows="7"
              maxLength={16000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="粘贴笔记或对话，最多 16000 字…"
            />
          </label>
          <label className="filepick">
            也可以选择 TXT / Markdown 文件
            <input
              type="file"
              accept=".txt,.md,.markdown"
              onChange={loadFile}
            />
          </label>
        </>
      ) : (
        <>
          <h3>{title}</h3>
          <pre className="preview">{text}</pre>
          <label>
            课程归属
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">按问题自动匹配，或新建课程</option>
              {lib.lessons.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </label>
          {configured && (
            <label className="tick">
              <input
                type="checkbox"
                checked={ai}
                onChange={(e) => setAi(e.target.checked)}
              />
              同意将以上脱敏正文发送给 OpenAI，生成课程建议
            </label>
          )}
          <p className="tiny">
            {ai
              ? "AI 建议需要你核实后才会进入课程。"
              : "默认仅在本机摘录，不调用 AI。"}
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        {preview && (
          <button
            disabled={busy}
            onClick={() => {
              setPreview(false);
              setAi(false);
            }}
          >
            返回编辑
          </button>
        )}
        <button
          className="darkbtn"
          disabled={!text.trim() || busy}
          onClick={preview ? save : review}
        >
          {busy ? "正在整理…" : preview ? "保存并查看建议" : "预览脱敏结果"}{" "}
          <Icon name="arrow" />
        </button>
      </footer>
    </Modal>
  );
}
export function Chat({ lib, active, configured, add, review }) {
  const [q, setQ] = useState(""),
    [consent, setConsent] = useState(false),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const history = lib.materials.filter(
    (m) =>
      (m.kind === "chat" && active.sourceIds.includes(m.id)) ||
      (m.kind === "chat" &&
        lib.pending.some(
          (p) => p.sourceId === m.id && p.lessonId === active.id,
        )),
  );
  const context = redact(
    [active.title, active.body, ...history.slice(-3).map((m) => m.text)].join(
      "\n\n",
    ),
  ).slice(-8000);
  async function send() {
    setBusy(true);
    setErr("");
    try {
      const question = redact(q.trim());
      const d = await requestAI(question, context);
      add((s) =>
        importMaterial(s, {
          kind: "chat",
          targetId: active.id,
          title: question.slice(0, 80),
          text: `我：${question}\n\nAI：${d.explanation}`,
          ...d,
        }),
      );
      setQ("");
      setConsent(false);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel pad">
      <div className="kicker">
        <Icon name="chat" /> STUDY DIALOGUE
      </div>
      <h2>围绕这节课继续问</h2>
      <p className="muted">当前课程：{active.title}</p>
      {history.map((m) => (
        <div className="chatline" key={m.id}>
          <strong>{m.title}</strong>
          <p className="prose">{m.text}</p>
        </div>
      ))}
      {!configured && (
        <div className="notice">
          <strong>当前为本地模式</strong>
          <p>
            要在这里获得真实 AI 回答，在项目的 .env 配置 OPENAI_API_KEY
            后重启。也可以把已有对话导入，离线整理成课程。
          </p>
        </div>
      )}
      <label>
        你的问题
        <textarea
          rows="3"
          maxLength={2000}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setConsent(false);
          }}
          placeholder={active.next}
        />
      </label>
      {configured && q.trim() && (
        <details>
          <summary>查看本次发送内容（脱敏后）</summary>
          <pre className="preview">
            {redact(q)}
            {"\n\n"}
            {context}
          </pre>
        </details>
      )}
      <label className="tick">
        <input
          type="checkbox"
          checked={consent}
          disabled={!configured || !q.trim() || busy}
          onChange={(e) => setConsent(e.target.checked)}
        />
        同意将脱敏问题、当前课程和相关近期对话发送给 OpenAI
      </label>
      <div className="actions">
        <button
          className="darkbtn"
          disabled={!configured || !q.trim() || !consent || busy}
          onClick={send}
        >
          {busy ? "等待回答…" : "发送问题"} <Icon name="arrow" />
        </button>
        <button onClick={review}>查看课程建议</button>
      </div>
      {err && <p role="alert">{err}</p>}
    </div>
  );
}

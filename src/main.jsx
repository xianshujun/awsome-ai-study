import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { loadLibrary, saveLibrary, resolveProposal } from "./library.js";
import { Icon, Cover } from "./Art.jsx";
import { ImportForm, Modal, Chat } from "./Forms.jsx";
import "./style.css";

const nav = [
  ["home", "home", "学习工作台"],
  ["courses", "book", "我的课程"],
  ["materials", "stack", "资料与对话"],
  ["chat", "chat", "学习对话"],
];
const num = (n) => String(n).padStart(2, "0");
function App() {
  const [lib, setLib] = useState(() => loadLibrary(localStorage)),
    [page, setPage] = useState("home"),
    [modal, setModal] = useState(null),
    [configured, setConfigured] = useState(false),
    [storageError, setStorageError] = useState(false),
    [notice, setNotice] = useState("");
  useEffect(() => {
    setStorageError(!saveLibrary(localStorage, lib));
  }, [lib]);
  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((s) => setConfigured(s.configured === true))
      .catch(() => {});
  }, []);
  function go(p) {
    setPage(p);
    setNotice("");
    window.scrollTo(0, 0);
  }
  const active =
    lib.lessons.find((l) => l.id === lib.activeId) || lib.lessons[0];
  const idx = lib.lessons.findIndex((l) => l.id === active.id),
    done = lib.completed.includes(active.id);
  function openLesson(l) {
    setLib((s) => ({ ...s, activeId: l.id }));
    go("lesson");
  }
  function edit(kind = "source", m = null) {
    setModal({ type: "import", kind, m });
  }
  function accept(id, yes) {
    setLib((s) => resolveProposal(s, id, yes));
  }
  const sourceCard = (m) => (
    <details className="material" key={m.id}>
      <summary>
        <span className="square">
          <Icon name={m.kind === "chat" ? "chat" : "file"} />
        </span>
        <span>
          <small>{m.kind === "chat" ? "学习对话" : "源资料"}</small>
          <strong>{m.title}</strong>
        </span>
        <span className="expand">展开</span>
      </summary>
      <div className="inside">
        <p className="prose">{m.text}</p>
        <button onClick={() => edit(m.kind, m)}>更新这份材料</button>
      </div>
    </details>
  );
  const lessons = (short = false) => (
    <div className="panel rows">
      {(short ? lib.lessons.slice(0, 3) : lib.lessons).map((l, i) => (
        <button key={l.id} className="row" onClick={() => openLesson(l)}>
          <span
            className={
              "sequence " +
              (lib.completed.includes(l.id)
                ? "finished"
                : i === idx
                  ? "current"
                  : "")
            }
          >
            {lib.completed.includes(l.id) ? <Icon name="check" /> : num(i + 1)}
          </span>
          <span className="rowtext">
            <small>LESSON {num(i + 1)}</small>
            <strong>{l.title}</strong>
          </span>
          {l.id === active.id && <span className="tag">当前</span>}
          <Icon name="arrow" size={16} />
        </button>
      ))}
    </div>
  );
  const heading = {
    home: [
      "WORKSPACE / OVERVIEW",
      "学习工作台",
      "把一次对话，变成下一步可以走的学习路径。",
    ],
    courses: [
      "LIBRARY / COURSES",
      "我的课程",
      "从问题出发，按自己的节奏学习。",
    ],
    materials: [
      "LIBRARY / SOURCES",
      "资料与对话",
      "保存学习的依据，也保留还没弄懂的问题。",
    ],
    lesson: ["LIBRARY / READER", "课程笔记", ""],
    chat: [
      "WORKSPACE / DIALOGUE",
      "学习对话",
      "让新问题接着上一次的理解往前走。",
    ],
    review: [
      "LIBRARY / REVIEW",
      "课程更新",
      "先看建议，再决定哪些内容值得留下。",
    ],
  }[page];
  return (
    <>
      <aside>
        <div className="brand">
          <img src="/mark.svg" alt="" />
          <div>
            <b>拾问</b>
            <small>STUDY FOLIO</small>
          </div>
        </div>
        <p className="sidecap">个人工作区</p>
        <nav>
          {nav.map(([p, icon, n]) => (
            <button
              key={p}
              className={
                page === p ||
                (page === "lesson" && p === "courses") ||
                (page === "review" && p === "materials")
                  ? "on"
                  : ""
              }
              onClick={() => go(p)}
            >
              <Icon name={icon} />
              <span>{n}</span>
            </button>
          ))}
        </nav>
        <div className="sidefoot">
          <span className="dot" /> 私人学习空间 <small>LOCAL FIRST</small>
        </div>
      </aside>
      <main>
        <header className="top">
          <span>
            我的空间 <em>/</em> <b>{heading[1]}</b>
          </span>
          <button
            className="privacy"
            onClick={() => setModal({ type: "privacy" })}
          >
            <span className="dot" /> 本地优先 <Icon name="shield" size={14} />
          </button>
        </header>
        <div className="canvas">
          <div className="headline">
            <div>
              <div className="kicker">
                <i /> {heading[0]}
              </div>
              <h1>{heading[1]}</h1>
              {heading[2] && <p>{heading[2]}</p>}
            </div>
            {page !== "lesson" && (
              <button className="darkbtn" onClick={() => edit()}>
                <Icon name="plus" size={16} /> 导入材料
              </button>
            )}
          </div>
          {storageError && (
            <p role="alert">当前浏览器无法保存，离开页面可能丢失本次更改。</p>
          )}
          {notice && (
            <p role="status" className="notice">
              {notice}
            </p>
          )}
          {page === "home" && (
            <>
              <section className="hero">
                <div>
                  <div className="kicker">
                    <span className="blackline" /> CONTINUE LEARNING{" "}
                    <span>／ 第 {num(idx + 1)} 节</span>
                  </div>
                  <h2>{active.id === 'lesson-observe' ? 'AI 如何操作浏览器？' : active.title}</h2>
                  <p>{active.id === 'lesson-observe' ? `从这里开始：${active.title}` : `下一问：${[...active.next].slice(0, 65).join('')}${active.next.length > 65 ? '…' : ''}`}</p>
                  <button
                    className="darkbtn"
                    onClick={() => openLesson(active)}
                  >
                    继续学习 <Icon name="arrow" size={16} />
                  </button>
                </div>
                <Cover />
              </section>
              <div className="dashboard">
                <section>
                  <div className="secHead">
                    <span className="sectionicon">
                      <Icon name="branch" />
                    </span>
                    <h2>学习路径</h2>
                    <button className="textbtn" onClick={() => go("courses")}>
                      全部课程 <Icon name="arrow" size={14} />
                    </button>
                  </div>
                  {lessons(true)}
                </section>
                <section>
                  <div className="secHead">
                    <span className="sectionicon">
                      <Icon name="stack" />
                    </span>
                    <h2>学习档案</h2>
                  </div>
                  <div className="panel stats">
                    <span className="kicker">FOLIO INDEX</span>
                    <div className="numbers">
                      {[
                        ["课程", lib.lessons.length, "courses"],
                        ["材料", lib.materials.length, "materials"],
                        ["待审", lib.pending.length, "review"],
                      ].map(([n, v, p]) => (
                        <button key={p} onClick={() => go(p)}>
                          <b>{num(v)}</b>
                          <span>{n}</span>
                        </button>
                      ))}
                    </div>
                    <div className="progress">
                      <i
                        style={{
                          width: `${(100 * lib.completed.length) / lib.lessons.length}%`,
                        }}
                      />
                    </div>
                    <small>
                      已完成 {lib.completed.length} / {lib.lessons.length} 节
                    </small>
                  </div>
                  <button className="note" onClick={() => go("chat")}>
                    <Icon name="chat" />
                    <span>
                      <b>带着问题，继续聊</b>
                      <small>围绕当前课程发起学习对话</small>
                    </span>
                    <Icon name="arrow" size={16} />
                  </button>
                </section>
              </div>
            </>
          )}
          {page === "courses" && lessons()}
          {page === "materials" && (
            <>
              <button className="reviewLink" onClick={() => go("review")}>
                <Icon name="branch" /> 待审课程更新（{lib.pending.length}）
                <Icon name="arrow" />
              </button>
              <div className="panel">{lib.materials.map(sourceCard)}</div>
            </>
          )}
          {page === "lesson" && (
            <article className="panel pad">
              <div className="kicker">
                LESSON {num(idx + 1)} / {num(lib.lessons.length)}
              </div>
              <h2>{active.title}</h2>
              <p className="prose">{active.body}</p>
              <div className="notice">
                <small>下一问</small>
                <p>{active.next}</p>
              </div>
              <div className="actions">
                <button className="darkbtn" onClick={() => go("chat")}>
                  <Icon name="chat" /> 继续追问
                </button>
                <button
                  onClick={() =>
                    setLib((s) => ({
                      ...s,
                      completed: done
                        ? s.completed.filter((id) => id !== active.id)
                        : [...s.completed, active.id],
                    }))
                  }
                >
                  {done ? "撤销完成标记" : "标记已学完"}
                </button>
                {idx < lib.lessons.length - 1 && (
                  <button onClick={() => openLesson(lib.lessons[idx + 1])}>
                    下一节 →
                  </button>
                )}
              </div>
              <h3>课程依据</h3>
              {lib.materials
                .filter((m) => active.sourceIds.includes(m.id))
                .map(sourceCard)}
            </article>
          )}
          {page === "review" &&
            (lib.pending.length ? (
              lib.pending.map((p) => {
                const old = lib.lessons.find((l) => l.id === p.lessonId);
                return (
                  <section className="panel pad proposal" key={p.id}>
                    <div className="kicker">
                      {old ? "补充旧课" : "新增课程"} ／{" "}
                      {p.origin === "ai-suggestion"
                        ? "AI 建议 · 待核实"
                        : "本地摘录 · 待核实"}
                    </div>
                    <h2>{p.title}</h2>
                    {old && (
                      <details>
                        <summary>对照原课程：{old.title}</summary>
                        <p className="prose">{old.body}</p>
                      </details>
                    )}
                    <p className="prose">{p.body}</p>
                    <p className="muted">下一问：{p.next}</p>
                    {p.conflict && <p role="alert">{p.conflict}</p>}
                    <small>
                      依据：
                      {lib.materials.find((m) => m.id === p.sourceId)?.title}
                    </small>
                    <div className="actions">
                      <button
                        className="darkbtn"
                        onClick={() => accept(p.id, true)}
                      >
                        采纳更新
                      </button>
                      <button onClick={() => accept(p.id, false)}>
                        丢弃建议
                      </button>
                    </div>
                  </section>
                );
              })
            ) : (
              <div className="panel pad">
                <Icon name="check" />
                <h2>没有待审建议</h2>
                <p>已采纳的更新可以在课程中查看。</p>
                <button onClick={() => openLesson(active)}>
                  查看当前课程 →
                </button>
              </div>
            ))}
          {page === "chat" && (
            <Chat
              key={active.id}
              lib={lib}
              active={active}
              configured={configured}
              add={setLib}
              review={() => go("review")}
            />
          )}
          <div className="colophon">
            STUDY FOLIO <span>学习，从一个问题开始。</span>
          </div>
        </div>
      </main>
      {modal?.type === "privacy" && (
        <Modal title="你的资料存在哪里？" close={() => setModal(null)}>
          <p>
            学习库只保存在当前浏览器，不会推送到
            GitHub。清理站点数据会删除个人学习记录；同一浏览器配置文件的其他使用者也可能看到它们。
          </p>
          <p>
            导入时先过滤常见凭证，再由你预览。自动过滤不是保密保证，请勿粘贴真实凭证。只有明确勾选同意时，才会将对应的脱敏材料发送给
            OpenAI。
          </p>
          <small>
            当前状态：{configured ? "已配置 AI 服务" : "本地模式 · 未连接 AI"}
          </small>
        </Modal>
      )}
      {modal?.type === "import" && (
        <ImportForm
          lib={lib}
          initialKind={modal.kind}
          material={modal.m}
          configured={configured}
          close={() => setModal(null)}
          submit={(fn) => {
            const updated = fn(lib);
            setLib(updated);
            setModal(null);
            go("review");
            if (updated === lib)
              setNotice("这份材料没有变化，未重复生成建议。");
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);

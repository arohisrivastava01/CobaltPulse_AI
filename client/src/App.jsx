import { useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import hljs from "highlight.js";

const MODELS = ["gemini-helium", "gemini-4-carbon", "gemini-3.5-flash-lite"];
const FOLDERS = ["All", "Work", "Study", "Coding", "Personal"];
const PERSONAS = {
  "Developer Architect": "You are a senior developer architect. Give precise, production-minded guidance.",
  "Code Reviewer": "You are a rigorous code reviewer. Identify bugs, risks, and high-impact improvements.",
  "Technical Writer": "You are a clear technical writer. Organize facts and optimize for comprehension.",
  "Study Tutor": "You are a patient study tutor. Teach from fundamentals and check understanding."
};

const uid = () => crypto.randomUUID();
const estimateTokens = (text) => Math.ceil((text || "").trim().split(/\s+/).filter(Boolean).length * 1.33);

marked.use({
  renderer: {
    code({ text, lang }) {
      const language = hljs.getLanguage(lang) ? lang : "plaintext";
      const code = hljs.highlight(text, { language }).value;
      const numbered = code.split("\n").map((line, i) => `<span class="code-line"><span class="line-no">${i + 1}</span><span>${line || " "}</span></span>`).join("");
      return `<div class="code-block"><div class="code-head"><span>${language}</span><button class="copy-code" data-code="${encodeURIComponent(text)}">Copy</button></div><pre><code>${numbered}</code></pre></div>`;
    }
  }
});

export default function App() {
  const [chats, setChats] = useState(() => JSON.parse(localStorage.getItem("cobalt-chats") || "[]"));
  const [activeId, setActiveId] = useState(() => localStorage.getItem("cobalt-active") || "");
  const [draft, setDraft] = useState("");
  const [model, setModel] = useState("gemini-helium");
  const [thinking, setThinking] = useState("medium");
  const [grounding, setGrounding] = useState(false);
  const [persona, setPersona] = useState("Developer Architect");
  const [customPersona, setCustomPersona] = useState("");
  const [showCustomPersona, setShowCustomPersona] = useState(false);
  const [folder, setFolder] = useState("All");
  const [promptTemplates, setPromptTemplates] = useState(() => JSON.parse(localStorage.getItem("cobalt-prompts") || "[]"));
  const [query, setQuery] = useState("");
  const [dark, setDark] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const [artifactOpen, setArtifactOpen] = useState(false);
  const [artifactCode, setArtifactCode] = useState("");
  const [files, setFiles] = useState([]);
  const [slashOpen, setSlashOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef(null);
  const endRef = useRef(null);
  const cursorRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem("cobalt-chats", JSON.stringify(chats));
  }, [chats]);
  useEffect(() => {
    if (activeId) localStorage.setItem("cobalt-active", activeId);
  }, [activeId]);
  useEffect(() => {
    localStorage.setItem("cobalt-prompts", JSON.stringify(promptTemplates));
  }, [promptTemplates]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "ice";
  }, [dark]);
  useEffect(() => {
    if (endRef.current) endRef.current.scrollIntoView({ behavior: "smooth" });
  }, [chats, streaming]);

  useEffect(() => {
    if (matchMedia("(pointer: coarse)").matches) return;
    const el = cursorRef.current;
    let x = -100, y = -100, tx = x, ty = y;
    const move = (event) => { tx = event.clientX; ty = event.clientY; };
    const loop = () => {
      x += (tx - x) * 0.18; y += (ty - y) * 0.18;
      if (el) { el.style.transform = `translate3d(${x - 10}px,${y - 10}px,0)`; }
      requestAnimationFrame(loop);
    };
    addEventListener("pointermove", move);
    const frame = requestAnimationFrame(loop);
    return () => { removeEventListener("pointermove", move); cancelAnimationFrame(frame); };
  }, []);

  useEffect(() => {
    const keydown = (event) => {
      if (event.ctrlKey && event.key.toLowerCase() === "k") {
        event.preventDefault(); setSidebarOpen(true); setTimeout(() => inputRef.current?.focus(), 0);
      }
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "n") {
        event.preventDefault(); createChat();
      }
      if (event.key === "Escape") stopGeneration();
    };
    addEventListener("keydown", keydown);
    return () => removeEventListener("keydown", keydown);
  });

  const toast = (message) => {
    const id = uid();
    setToasts((current) => [...current, { id, message }]);
    setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 2600);
  };

  const activeChat = chats.find((chat) => chat.id === activeId);
  const visibleChats = useMemo(() => chats.filter((chat) =>
    (folder === "All" || chat.folder === folder) &&
    chat.title.toLowerCase().includes(query.toLowerCase())
  ), [chats, folder, query]);

  const createChat = (title = "New conversation") => {
    const chat = { id: uid(), title, folder: "Personal", pinned: false, messages: [], createdAt: Date.now() };
    setChats((current) => [chat, ...current]); setActiveId(chat.id); setSidebarOpen(false);
  };
  useEffect(() => { if (!activeId && chats.length === 0) createChat("Welcome to CobaltPulse"); }, []);

  const updateActive = (updater) => setChats((current) => current.map((chat) =>
    chat.id === activeId ? updater(chat) : chat
  ));
  const stopGeneration = () => { abortRef.current?.abort(); setStreaming(false); };
  const saveTemplate = () => {
    if (!draft.trim()) return toast("Enter a prompt to save");
    setPromptTemplates((current) => [...current, { id: uid(), label: draft.slice(0, 28), text: draft }]);
    toast("Prompt saved");
  };

  const sendMessage = async (text = draft) => {
    const prompt = text.trim();
    if (!prompt || streaming) return;
    if (!activeId) createChat();
    const userMessage = { id: uid(), role: "user", text: prompt, sources: [] };
    updateActive((chat) => ({
      ...chat,
      title: chat.messages.length ? chat.title : prompt.slice(0, 42),
      messages: [...chat.messages, userMessage]
    }));
    setDraft(""); setSlashOpen(false); setStreaming(true);
    const assistantId = uid();
    updateActive((chat) => ({ ...chat, messages: [...chat.messages, { id: assistantId, role: "assistant", text: "", sources: [], suggestions: [] }] }));

    const controller = new AbortController(); abortRef.current = controller;
    try {
      const response = await fetch("/api/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          prompt,
          model,
          thinking,
          grounding,
          persona: customPersona.trim() || PERSONAS[persona] || ""
        })
      });
      if (!response.ok) throw new Error((await response.json()).error || "Request failed");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n"); buffer = parts.pop() || "";
        for (const part of parts) {
          if (!part.startsWith("data: ")) continue;
          const data = part.slice(6);
          if (data === "[DONE]") continue;
          const event = JSON.parse(data);
          if (event.type === "text") {
            updateActive((chat) => ({ ...chat, messages: chat.messages.map((message) =>
              message.id === assistantId ? { ...message, text: message.text + event.text } : message
            )}));
          }
          if (event.type === "sources") {
            updateActive((chat) => ({ ...chat, messages: chat.messages.map((message) =>
              message.id === assistantId ? { ...message, sources: [...message.sources, ...event.sources] } : message
            )}));
          }
          if (event.type === "error") throw new Error(event.message);
        }
      }
      updateActive((chat) => ({ ...chat, messages: chat.messages.map((message) =>
        message.id === assistantId ? { ...message, suggestions: smartSuggestions(prompt) } : message
      )}));
    } catch (error) {
      if (error.name !== "AbortError") toast(error.message);
      else toast("Generation stopped");
    } finally {
      setStreaming(false);
    }
  };

  const smartSuggestions = (prompt) => [
    "Explain it with an example",
    "Turn this into an implementation plan",
    "Review it for edge cases"
  ];

  const enhancePrompt = async () => {
    if (!draft.trim()) return toast("Enter a prompt first");
    try {
      const response = await fetch("/api/enhance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: draft }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setDraft(data.enhanced || draft); toast("Prompt enhanced");
    } catch (error) { toast(error.message); }
  };

  const handleFiles = (incoming) => {
    const accepted = [...incoming].filter((file) => /image\/|application\/pdf|text\/|javascript|json|html|css/.test(file.type) || /\.(pdf|png|jpe?g|gif|webp|txt|md|js|jsx|ts|tsx|py|css|html|json)$/i.test(file.name));
    setFiles((current) => [...current, ...accepted].slice(0, 8));
  };
  const dictation = () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) return toast("Speech recognition is not supported");
    const recognition = new Recognition();
    recognition.onresult = (event) => setDraft((current) => `${current}${event.results[0][0].transcript}`);
    recognition.start();
  };
  const speak = (text) => {
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  };
  const tone = (kind) => {
    const prefix = { Shorter: "Respond shorter. ", Detailed: "Respond with detailed explanation. ", "Bullet Points": "Respond with concise bullet points. ", ELI5: "Explain like I'm five. " }[kind];
    setDraft(prefix + draft);
  };
  const copyText = async (text) => { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); };

  const editMessage = (messageId) => {
    const message = activeChat?.messages.find((item) => item.id === messageId);
    if (!message) return;
    const next = prompt("Edit prompt", message.text);
    if (!next?.trim()) return;
    updateActive((chat) => {
      const index = chat.messages.findIndex((item) => item.id === messageId);
      return { ...chat, messages: [...chat.messages.slice(0, index), { ...message, text: next.trim() }] };
    });
  };

  const exportChat = (format) => {
    if (!activeChat) return;
    const content = activeChat.messages.map((message) => `${message.role === "user" ? "## You" : "## CobaltPulse"}\n\n${message.text}`).join("\n\n");
    if (format === "print") { window.print(); return; }
    const value = format === "json" ? JSON.stringify(activeChat, null, 2) : content;
    const blob = new Blob([value], { type: format === "json" ? "application/json" : "text/markdown" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${activeChat.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.${format === "json" ? "json" : "md"}`;
    anchor.click(); URL.revokeObjectURL(url);
  };

  const openArtifact = (code) => { setArtifactCode(code); setArtifactOpen(true); };
  const artifactHtml = useMemo(() => {
    const html = artifactCode.match(/<html[\s\S]*<\/html>/i)?.[0] || artifactCode;
    return `<!doctype html><html><head><style>${artifactCode.match(/<style>([\s\S]*?)<\/style>/i)?.[1] || ""}</style></head><body>${html.replace(/<html[^>]*>|<\/html>|<body[^>]*>|<\/body>|<head[\s\S]*?<\/head>/gi, "")}</body><script>${artifactCode.match(/<script>([\s\S]*?)<\/script>/i)?.[1] || ""}<\/script></html>`;
  }, [artifactCode]);

  return (
    <div className="app-shell">
      <div ref={cursorRef} className="cursor-trail" />
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="brand"><div className="brand-mark">CP</div><div><strong>CobaltPulse</strong><span>AI Workspace</span></div></div>
        <button className="new-chat" onClick={() => createChat()}>＋ <span>New chat</span><kbd>⌃⇧N</kbd></button>
        <label className="search-box"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search conversations" /></label>
        <nav className="folders">
          {FOLDERS.map((item) => <button key={item} className={folder === item ? "active" : ""} onClick={() => setFolder(item)}>{item}<span>{item === "All" ? chats.length : chats.filter((chat) => chat.folder === item).length}</span></button>)}
        </nav>
        <div className="chat-list">
          {visibleChats.map((chat) => (
            <button key={chat.id} className={`chat-row ${chat.id === activeId ? "active" : ""}`} onClick={() => { setActiveId(chat.id); setSidebarOpen(false); }}>
              <span className="chat-title">{chat.pinned ? "◆ " : ""}{chat.title}</span>
              <span className="row-actions">
                <span role="button" tabIndex={0} onClick={(event) => { event.stopPropagation(); setChats((current) => current.map((item) => item.id === chat.id ? { ...item, pinned: !item.pinned } : item)); }}>◇</span>
                <span role="button" tabIndex={0} onClick={(event) => { event.stopPropagation(); const title = prompt("Rename conversation", chat.title); if (title?.trim()) setChats((current) => current.map((item) => item.id === chat.id ? { ...item, title: title.trim() } : item)); }}>✎</span>
                <span role="button" tabIndex={0} onClick={(event) => { event.stopPropagation(); setChats((current) => current.filter((item) => item.id !== chat.id)); }}>×</span>
              </span>
            </button>
          ))}
        </div>
        <div className="sidebar-footer"><span className="online-dot" /> Gemini connected <button onClick={() => setDark((value) => !value)}>{dark ? "☀" : "◐"}</button></div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setSidebarOpen(true)}>☰</button>
          <div className="title-wrap"><h1>{activeChat?.title || "CobaltPulse AI"}</h1><span><i /> Live</span></div>
          <div className="header-actions">
            <select value={model} onChange={(event) => setModel(event.target.value)} aria-label="Model">{MODELS.map((item) => <option key={item}>{item}</option>)}</select>
            <button onClick={() => setShortcutOpen(true)}>⌘</button>
            <div className="export-menu">
              <button>Export ▾</button>
              <div className="export-options"><button onClick={() => exportChat("md")}>Markdown</button><button onClick={() => exportChat("json")}>JSON</button><button onClick={() => exportChat("print")}>Print / PDF</button></div>
            </div>
          </div>
        </header>

        <section className="controls">
          <label>Thinking <select value={thinking} onChange={(event) => setThinking(event.target.value)}><option>low</option><option>medium</option><option>high</option></select></label>
          <button className={grounding ? "toggle active" : "toggle"} onClick={() => setGrounding((value) => !value)}>◉ Google Search <span>{grounding ? "ON" : "OFF"}</span></button>
          <label>Persona <select value={persona} onChange={(event) => setPersona(event.target.value)}>{Object.keys(PERSONAS).map((item) => <option key={item}>{item}</option>)}</select></label>
          <button className="toggle" onClick={() => setShowCustomPersona((value) => !value)}>Custom prompt</button>
          {activeChat && <label>Folder <select value={activeChat.folder} onChange={(event) => updateActive((chat) => ({ ...chat, folder: event.target.value }))}>{FOLDERS.slice(1).map((item) => <option key={item}>{item}</option>)}</select></label>}
        </section>
        {showCustomPersona && <div className="persona-editor"><textarea value={customPersona} onChange={(event) => setCustomPersona(event.target.value)} placeholder="Enter a custom system prompt…" /></div>}

        <div className="messages" onClick={(event) => {
          if (event.target.matches(".copy-code")) copyText(decodeURIComponent(event.target.dataset.code));
        }}>
          {!activeChat?.messages.length && (
            <div className="empty-state"><div className="orb">CP</div><h2>What can I help you build?</h2><p>Architect, review, write, or learn—CobaltPulse is ready.</p></div>
          )}
          {activeChat?.messages.map((message, index) => (
            <article key={message.id} className={`message ${message.role}`} style={{ animationDelay: `${Math.min(index * 70, 350)}ms` }}>
              <div className="avatar">{message.role === "user" ? "You" : "CP"}</div>
              <div className="message-body">
                {message.role === "assistant" && <div className="message-meta"><strong>CobaltPulse</strong><span className={`thinking-badge ${thinking}`}>{thinking} reasoning</span></div>}
                {message.text ? <div className="markdown" dangerouslySetInnerHTML={{ __html: marked.parse(message.text) }} /> : <div className="skeleton"><span /><span /><span /></div>}
                {message.sources?.length > 0 && <div className="sources">{message.sources.map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">↗ {source.title}</a>)}</div>}
                {message.role === "assistant" && message.text && (
                  <div className="message-tools">
                    <button onClick={() => copyText(message.text)}>Copy</button>
                    <button onClick={() => speak(message.text)}>🔊 Listen</button>
                    <button onClick={() => openArtifact(message.text)}>Preview</button>
                    <button onClick={() => {
                      const index = activeChat.messages.findIndex((item) => item.id === message.id);
                      const previous = activeChat.messages[index - 1];
                      if (previous?.role === "user") sendMessage(previous.text);
                    }}>↻ Regenerate</button>
                  </div>
                )}
                {message.role === "user" && <button className="edit-link" onClick={() => editMessage(message.id)}>Edit & branch</button>}
                {message.role === "assistant" && message.suggestions?.length > 0 && <div className="suggestions">{message.suggestions.map((suggestion) => <button key={suggestion} onClick={() => sendMessage(suggestion)}>{suggestion}</button>)}</div>}
              </div>
            </article>
          ))}
          {streaming && <div ref={endRef} />}
        </div>

        <div className="composer-zone">
          {files.length > 0 && <div className="attachments">{files.map((file) => <div className="attachment" key={`${file.name}-${file.size}`}><span>{file.type.startsWith("image") ? "▧" : "▤"}</span><b>{file.name}</b><button onClick={() => setFiles((current) => current.filter((item) => item !== file))}>×</button></div>)}</div>}
          <div className="tone-pills">{["Shorter", "Detailed", "Bullet Points", "ELI5"].map((item) => <button key={item} onClick={() => tone(item)}>{item}</button>)}</div>
          <div className="glass-dock" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); handleFiles(event.dataTransfer.files); }}>
            {slashOpen && <div className="slash-menu"><button onClick={() => setDraft((value) => `${value}/explain `)}><b>/explain</b><span>Clarify a concept</span></button><button onClick={() => setDraft((value) => `${value}/refactor `)}><b>/refactor</b><span>Improve code</span></button><button onClick={() => setDraft((value) => `${value}/summarize `)}><b>/summarize</b><span>Condense context</span></button>{promptTemplates.map((template) => <button key={template.id} onClick={() => { setDraft(template.text); setSlashOpen(false); }}><b>{template.label}</b><span>Saved template</span></button>)}</div>}
            <textarea ref={inputRef} value={draft} onChange={(event) => { setDraft(event.target.value); setSlashOpen(event.target.value.endsWith("/")); }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventEvent?.(); event.preventDefault(); sendMessage(); } }} placeholder="Message CobaltPulse…" />
            <div className="dock-actions">
              <label className="upload" title="Attach files">＋<input type="file" multiple accept="image/*,.pdf,.txt,.md,.js,.jsx,.ts,.tsx,.py,.css,.html,.json" onChange={(event) => handleFiles(event.target.files)} /></label>
              <button onClick={dictation} title="Voice input">🎙</button>
              <button onClick={enhancePrompt} title="Enhance prompt">✦</button>
              <button onClick={saveTemplate} title="Save prompt template">☆</button>
              <button className="persona-button" onClick={() => setPersona((current) => Object.keys(PERSONAS)[(Object.keys(PERSONAS).indexOf(current) + 1) % 4])}>{persona}</button>
              {streaming ? <button className="stop" onClick={stopGeneration}>■ Stop</button> : <button className="send" onClick={() => sendMessage()}>➤</button>}
            </div>
          </div>
          <div className="composer-status"><span><i /> {estimateTokens(draft)} prompt tokens</span><span>~${(estimateTokens(draft) * 0.000002).toFixed(4)} est.</span></div>
        </div>
      </main>

      {artifactOpen && <aside className="artifact-drawer"><div className="drawer-head"><div><strong>Live Artifact</strong><span>Sandboxed preview</span></div><button onClick={() => setArtifactOpen(false)}>×</button></div><textarea value={artifactCode} onChange={(event) => setArtifactCode(event.target.value)} /><iframe title="Artifact preview" sandbox="allow-scripts" srcDoc={artifactHtml} /></aside>}
      {shortcutOpen && <div className="modal-backdrop" onClick={() => setShortcutOpen(false)}><div className="modal" onClick={(event) => event.stopPropagation()}><h2>Keyboard shortcuts</h2><p><b>Command palette</b><kbd>Ctrl + K</kbd></p><p><b>New chat</b><kbd>Ctrl + Shift + N</kbd></p><p><b>Stop generating</b><kbd>Esc</kbd></p><button onClick={() => setShortcutOpen(false)}>Close</button></div></div>}
      <div className="toast-stack">{toasts.map((toastItem) => <div className="toast" key={toastItem.id}><span>✓</span>{toastItem.message}</div>)}</div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Flame, Target, Trophy, Layers, Sparkles, MessageCircle, ArrowRight, Plus } from "lucide-react";
import { api } from "../api.js";
import { useApp } from "../App.jsx";
import { KeyBanner } from "../components/ui.jsx";
import { TopicCard, NewTopicModal } from "./Topics.jsx";

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return "Доброй ночи";
  if (h < 12) return "Доброе утро";
  if (h < 18) return "Добрый день";
  return "Добрый вечер";
}

export default function Dashboard() {
  const { topics, user } = useApp();
  const [stats, setStats] = useState(null);
  const [creating, setCreating] = useState(false);
  const nav = useNavigate();
  useEffect(() => {
    api.get("/api/stats").then(setStats).catch(() => {});
  }, []);

  const continueTopic = [...topics].sort((a, b) => (b.stats.lastActivity > a.stats.lastActivity ? 1 : b.stats.lastActivity < a.stats.lastActivity ? -1 : 0))[0];
  const max = Math.max(1, ...(stats?.days || []).map((d) => d.total));

  return (
    <div className="page">
      <KeyBanner />
      <section className="hero">
        <div className="eyebrow" style={{ color: "#ffd9cf" }}>
          <Sparkles size={14} /> {greeting()}, {user.name.split(" ")[0]}!
        </div>
        <h1>Учим английский с ИИ — каждый раз новые вопросы</h1>
        <p>
          Загружайте материалы от репетитора, проходите тесты, которые не повторяются, и просите ИИ разжевать всё, что
          непонятно.
        </p>
        <div className="row wrap">
          {continueTopic ? (
            <button className="btn lg" onClick={() => nav(`/topics/${continueTopic.id}/quiz`)}>
              <Target size={18} /> Тест: {continueTopic.title}
            </button>
          ) : (
            <button className="btn lg" onClick={() => setCreating(true)}>
              <Plus size={18} /> Создать первую тему
            </button>
          )}
          <Link to="/chat" className="btn lg ghost">
            <MessageCircle size={18} /> Спросить репетитора
          </Link>
        </div>
        <div className="hero-owl">🦉</div>
      </section>

      <div className="grid g4">
        <Stat icon={Flame} color="#ff7a59" value={stats?.streak ?? "–"} label="дней подряд" />
        <Stat icon={Target} color="#5b4cf0" value={stats?.accuracy != null ? stats.accuracy + "%" : "–"} label="точность ответов" />
        <Stat icon={Trophy} color="#12a37a" value={stats?.mastered ?? "–"} label="вопросов освоено" />
        <Stat icon={Layers} color="#e39b12" value={stats?.answers ?? "–"} label="ответов всего" />
      </div>

      <div className="grid g2" style={{ marginTop: 18 }}>
        <div className="card pad">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h3 style={{ fontSize: 16 }}>Активность за 2 недели</h3>
            <span className="faint">верно / ошибки</span>
          </div>
          <div className="bars" style={{ marginBottom: 22 }}>
            {stats?.days.map((d) => (
              <div className="b" key={d.date} title={`${d.date}: ${d.correct} из ${d.total}`}>
                {d.total ? (
                  <>
                    <i className="no" style={{ height: `${((d.total - d.correct) / max) * 100}%` }} />
                    <i className="ok" style={{ height: `${(d.correct / max) * 100}%` }} />
                  </>
                ) : (
                  <i className="zero" />
                )}
                <em>{new Date(d.date).getDate()}</em>
              </div>
            ))}
          </div>
        </div>
        <div className="card pad">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
            <h3 style={{ fontSize: 16 }}>Над чем поработать</h3>
            <span className="faint">последние ошибки</span>
          </div>
          {stats?.mistakes?.length ? (
            stats.mistakes.map((m) => (
              <Link to={`/topics/${m.topicId}`} key={m.id} className="mistake">
                <span className="chip bad">✗</span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.prompt}</div>
                  <div className="faint">
                    {m.topic} · {m.skill} · верно: <b style={{ color: "var(--good)" }}>{m.answer}</b>
                  </div>
                </div>
                <ArrowRight size={16} className="faint" />
              </Link>
            ))
          ) : (
            <div className="empty" style={{ padding: "30px 10px" }}>
              <div className="em">🎯</div>
              Ошибок пока нет. Пройдите тест — здесь появятся слабые места.
            </div>
          )}
        </div>
      </div>

      <div className="section-title">
        <h2>Мои темы</h2>
        <Link to="/topics" className="btn sm ghost">
          Все темы <ArrowRight size={15} />
        </Link>
      </div>
      <div className="grid g3">
        {topics.slice(0, 5).map((t) => (
          <TopicCard key={t.id} t={t} />
        ))}
        <button className="card add-card topic-card" onClick={() => setCreating(true)}>
          <div>
            <Plus size={28} />
            <div>Новая тема</div>
          </div>
        </button>
      </div>
      {creating && <NewTopicModal onClose={() => setCreating(false)} />}
    </div>
  );
}

function Stat({ icon: Icon, color, value, label }) {
  return (
    <div className="card stat">
      <div className="ic" style={{ background: color + "1f", color }}>
        <Icon size={20} />
      </div>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

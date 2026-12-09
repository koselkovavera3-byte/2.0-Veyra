import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowRight, ArrowUpRight, Bot, Check, ChevronDown, Heart, Layers3, Menu, Search, ShieldCheck, ShoppingBag, Sparkles, X, MessageCircle, SlidersHorizontal, UserRound, WandSparkles } from "lucide-react";
import { employees, type Employee } from "./employees";
import "./style.css";

type Page = "home" | "catalog" | "builder" | "cabinet" | "services";
const categories = ["Все", ...Array.from(new Set(employees.map((e) => e.category)))];

function App() {
  const [page, setPage] = useState<Page>("home");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Все");
  const [sort, setSort] = useState("popular");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("veyra-favorites") || "[]"); } catch { return []; }
  });
  const [team, setTeam] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("veyra-team") || "[]"); } catch { return []; }
  });
  const [selected, setSelected] = useState<Employee | null>(null);
  const [mobile, setMobile] = useState(false);
  const [task, setTask] = useState("");
  const [notice, setNotice] = useState("");
  const [viOpen, setViOpen] = useState(false);
  const [viQuestion, setViQuestion] = useState("");
  const [viAnswer, setViAnswer] = useState("Привет! Я VI — помогу освоиться в VEYRA. Могу подсказать, кого выбрать для вашей задачи.");
  const [cabTab, setCabTab] = useState("Команда");

  useEffect(() => { localStorage.setItem("veyra-favorites", JSON.stringify(favorites)); }, [favorites]);
  useEffect(() => { localStorage.setItem("veyra-team", JSON.stringify(team)); }, [team]);

  const shown = useMemo(() => {
    const list = employees.filter((e) => {
      const text = (e.name + " " + e.role + " " + e.task + " " + e.category).toLowerCase();
      return (category === "Все" || e.category === category) && text.includes(query.toLowerCase()) && (!favoritesOnly || favorites.includes(e.id));
    });
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    if (sort === "vip") list.sort((a, b) => Number(b.vip) - Number(a.vip));
    return list;
  }, [category, query, sort, favoritesOnly, favorites]);

  const go = (next: Page) => { setPage(next); setMobile(false); setSelected(null); setNotice(""); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const toggleFavorite = (id: string) => setFavorites((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id]);
  const addToTeam = (employee: Employee) => {
    if (team.includes(employee.id)) { setNotice(employee.name + " уже в вашей команде."); return; }
    if (team.length >= 6) { setNotice("В демо-команде можно собрать до 6 сотрудников."); return; }
    setTeam((old) => [...old, employee.id]);
    setNotice(employee.name + " добавлен(а) в вашу команду.");
  };
  const nav = <>
    <button className={page === "home" ? "active" : ""} onClick={() => go("home")}>Главная</button>
    <button className={page === "catalog" ? "active" : ""} onClick={() => go("catalog")}>Маркетплейс</button>
    <button className={page === "builder" ? "active" : ""} onClick={() => go("builder")}>Конструктор</button>
    <button className={page === "services" ? "active" : ""} onClick={() => go("services")}>Студия</button>
  </>;

  const employeeCard = (e: Employee) => <article className="marketCard" key={e.id}>
    <button className="marketPortrait" onClick={() => setSelected(e)} aria-label={"Открыть " + e.name}>
      <span className="portraitFallback">{e.name.slice(0, 1)}</span>
      <img src={e.avatar} alt={e.name} loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} />
      {e.vip && <b className="vipBadge">VEYRA SELECT</b>}
      <span className="onlineDot" title="Карточка в каталоге" />
    </button>
    <button className={"favoriteBtn " + (favorites.includes(e.id) ? "isFavorite" : "")} onClick={() => toggleFavorite(e.id)} aria-label="В избранное"><Heart size={17} fill={favorites.includes(e.id) ? "currentColor" : "none"} /></button>
    <div className="marketInfo">
      <span className="marketCategory">{e.category}</span>
      <h3>{e.name}</h3>
      <strong>{e.role}</strong>
      <p>{e.task}</p>
      <div className="marketCardBottom"><span className="demoLabel">Профиль · DEMO</span><button onClick={() => setSelected(e)}>Подробнее <ArrowUpRight size={14}/></button></div>
    </div>
  </article>;

  return <>
    <header className="top">
      <button className="brand" onClick={() => go("home")}>VEYRA<span>MARKET</span></button>
      <nav>{nav}</nav>
      <div className="topActions">
        <button className="iconButton topFavorite" onClick={() => { go("catalog"); setFavoritesOnly(true); }} aria-label="Избранное"><Heart size={17}/><i>{favorites.length}</i></button>
        <button className="cabinetButton" onClick={() => go("cabinet")}><UserRound size={15}/> Мой кабинет</button>
      </div>
      <button className="menubtn" onClick={() => setMobile(!mobile)} aria-label="Меню"><Menu/></button>
    </header>
    {mobile && <div className="mobileNav">{nav}<button onClick={() => go("cabinet")}>Мой кабинет</button></div>}

    {page === "home" && <>
      <main className="hero wrap">
        <div className="heroCopy">
          <div className="eyebrow"><Sparkles size={14}/> VEYRA DIGITAL MARKETPLACE</div>
          <h1>Соберите команду.<br/><em>Передайте работу.</em></h1>
          <p className="lead">Маркетплейс AI-сотрудников, цифровых инструментов и готовых решений. Выберите помощника под свою задачу или соберите целую команду.</p>
          <div className="actions"><button className="primary" onClick={() => go("catalog")}>Открыть маркетплейс <ArrowRight size={16}/></button><button className="secondary" onClick={() => go("builder")}>Собрать команду</button></div>
          <div className="proof"><span><Check/> Каталог специалистов</span><span><ShieldCheck/> Прозрачный DEMO-статус</span></div>
        </div>
        <div className="heroArt"><div className="heroGlow"/><div className="heroShowcase">
          <div className="showcaseTop"><span className="eyebrow">ВАША КОМАНДА</span><span className="livePill">● ONLINE DEMO</span></div>
          <div className="showcasePerson"><div className="veraAvatar"><img src="/personas/vera.webp" alt="Вера" onError={(event) => { event.currentTarget.style.display = "none"; }}/><span>В</span></div><div><b>Вера</b><small>Координатор AI-команды</small></div><span className="roleTag">LEAD</span></div>
          {employees.slice(1, 4).map((e) => <div className="showcaseRow" key={e.id}><span className="miniAvatar">{e.name[0]}</span><span><b>{e.name}</b><small>{e.role}</small></span><Check size={15}/></div>)}
          <button className="showcaseLink" onClick={() => go("catalog")}>Посмотреть всех сотрудников <ArrowRight size={14}/></button>
        </div><div className="floatTag"><WandSparkles size={14}/> YOUR AI WORKFORCE</div></div>
      </main>
      <section className="ticker"><span>DISCOVER</span> · <span>CHOOSE</span> · <span>ASSEMBLE</span> · <span>WORK</span> · <span>DISCOVER</span> · <span>CHOOSE</span> · <span>ASSEMBLE</span></section>
      <section className="section wrap">
        <div className="sectionHead"><div><div className="eyebrow">КАТЕГОРИИ МАРКЕТПЛЕЙСА</div><h2>Найдите своего<br/><em>специалиста.</em></h2></div><p>Не нужно разбираться в сложных технологиях. Начните с задачи — VEYRA поможет подобрать подходящую роль.</p></div>
        <div className="categoryTiles">{[["Продажи","Клиенты, заявки и сделки","↗"],["Маркетинг","Контент, продвижение и бренд","✳"],["Офис","Планирование и документы","⌘"],["Разработка","Сайты и цифровые продукты","⌁"]].map(([name, desc, icon]) => <button className="categoryTile" key={name} onClick={() => { setCategory(name); go("catalog"); }}><span>{icon}</span><b>{name}</b><small>{desc}</small><ArrowUpRight size={16}/></button>)}</div>
      </section>
      <section className="section wrap featuredCatalog"><div className="sectionHead"><div><div className="eyebrow">ПОПУЛЯРНЫЕ ПРОФИЛИ</div><h2>Познакомьтесь с<br/><em>командой VEYRA.</em></h2></div><button className="textlink" onClick={() => go("catalog")}>Весь маркетплейс <ArrowRight/></button></div><div className="marketGrid">{employees.slice(0, 4).map(employeeCard)}</div><button className="primary featuredCta" onClick={() => go("catalog")}>Смотреть каталог <ArrowRight size={16}/></button></section>
      <section className="band"><div className="wrap bandInner"><div><div className="eyebrow">ПРОСТОЙ СТАРТ</div><h2>От задачи<br/>до <em>своей команды.</em></h2></div><div className="steps">{["Выберите направление и задачу","Откройте профили подходящих AI-сотрудников","Добавьте нужные роли в свою команду","Управляйте составом в личном кабинете"].map((s, i) => <div className="step" key={s}><b>0{i+1}</b><span>{s}</span><ArrowUpRight/></div>)}</div></div></section>
    </>}

    {page === "catalog" && <main className="page wrap marketplacePage">
      <div className="marketplaceIntro"><div><div className="eyebrow">VEYRA MARKETPLACE / DIGITAL PEOPLE</div><h1 className="pageTitle">Маркетплейс<br/><em>AI-сотрудников.</em></h1><p className="lead">Выбирайте цифровых специалистов по направлениям, сохраняйте понравившихся и собирайте собственную команду.</p></div><div className="catalogMetric"><ShoppingBag size={21}/><b>{employees.length}</b><span>профилей в каталоге</span></div></div>
      <div className="marketToolbar"><label className="search"><Search size={18}/><input placeholder="Поиск по имени, роли или задаче..." value={query} onChange={(e) => setQuery(e.target.value)}/><kbd>⌘ K</kbd></label><button className={"filterToggle " + (favoritesOnly ? "filterOn" : "")} onClick={() => setFavoritesOnly(!favoritesOnly)}><Heart size={15} fill={favoritesOnly ? "currentColor" : "none"}/> Избранное {favorites.length > 0 && <i>{favorites.length}</i>}</button><label className="sortSelect"><SlidersHorizontal size={15}/><select value={sort} onChange={(e) => setSort(e.target.value)}><option value="popular">Сначала рекомендуемые</option><option value="vip">Сначала VEYRA Select</option><option value="name">По имени</option></select><ChevronDown size={14}/></label></div>
      <div className="marketplaceBody"><aside className="categorySidebar"><b>Направления</b>{categories.map((c) => <button key={c} className={category === c ? "selectedCategory" : ""} onClick={() => setCategory(c)}>{c}<span>{c === "Все" ? employees.length : employees.filter((e) => e.category === c).length}</span></button>)}<div className="sidebarHint"><Sparkles size={16}/><b>Не знаете, кого выбрать?</b><p>Спросите VI — помощник подскажет, с чего начать.</p><button onClick={() => setViOpen(true)}>Спросить VI <ArrowRight size={13}/></button></div></aside>
        <div className="marketResults"><div className="resultsHeading"><span>{favoritesOnly ? "ИЗБРАННОЕ" : category === "Все" ? "ВСЕ СПЕЦИАЛИСТЫ" : category.toUpperCase()}</span><b>{shown.length} <small>найдено</small></b></div><div className="marketGrid">{shown.map(employeeCard)}</div>{shown.length === 0 && <div className="emptyState"><Sparkles/><h3>{favoritesOnly && favorites.length === 0 ? "Здесь пока пусто" : "Ничего не найдено"}</h3><p>{favoritesOnly ? "Отмечайте понравившихся сотрудников сердечком — они появятся здесь." : "Попробуйте изменить запрос или выбрать другое направление."}</p><button className="secondary" onClick={() => { setQuery(""); setCategory("Все"); setFavoritesOnly(false); }}>Сбросить фильтры</button></div>}</div>
      </div>
    </main>}

    {page === "builder" && <main className="page wrap"><div className="eyebrow">TEAM BUILDER / DEMO</div><h1 className="pageTitle">Соберите свою <em>команду.</em></h1><p className="lead">Выберите до шести специалистов и опишите задачу. Здесь сохраняется состав вашей демо-команды.</p><div className="teamSummary"><div><span className="eyebrow">ВАША КОМАНДА</span><strong>{team.length} / 6</strong><small>выбрано сотрудников</small></div><div className="teamChips">{team.length ? team.map((id) => <button key={id} onClick={() => setTeam((old) => old.filter((x) => x !== id))}>{employees.find((e) => e.id === id)?.name} <X size={12}/></button>) : <span>Добавьте сотрудников из маркетплейса.</span>}</div><button className="secondary" onClick={() => go("catalog")}>Выбрать сотрудников <ArrowRight size={14}/></button></div><div className="builderLayout"><div className="builderForm"><h3>Опишите вашу задачу</h3><label>Что вы хотите поручить команде?</label><textarea value={task} onChange={(e) => setTask(e.target.value)} placeholder="Например: обработать новые заявки, подготовить ответы и внести данные в таблицу..."/><button className="primary" onClick={() => setNotice(task.trim() ? "Черновик сценария сохранён в демо-режиме. Автоматическое выполнение пока не подключено." : "Сначала опишите задачу.")}>Сохранить сценарий <ArrowRight/></button>{notice && <p className="notice">{notice}</p>}</div><div className="workflow">{["Запрос и цель","Контекст и правила","AI-исполнители","Проверка результата"].map((x, i) => <React.Fragment key={x}><div className="workflowNode"><b>0{i+1}</b><span>{x}</span><Check/></div>{i < 3 && <div className="connector"/>}</React.Fragment>)}<span className="demoStamp">DEMO ONLY</span></div></div></main>}

    {page === "cabinet" && <main className="page wrap"><div className="eyebrow">PERSONAL WORKSPACE / DEMO</div><h1 className="pageTitle">Мой <em>кабинет.</em></h1><p className="lead">Ваше пространство для управления выбранными сотрудниками и сохранёнными профилями. Данные этого демо хранятся в браузере.</p><div className="cabinetWelcome"><div className="cabinetUserIcon"><UserRound/></div><div><b>Добро пожаловать в VEYRA</b><span>Личный кабинет · DEMO</span></div><span className="demoPill">LOCAL DEMO</span></div><div className="cabinetTabs">{["Команда","Избранное","Мои задачи"].map((t) => <button className={cabTab === t ? "tabActive" : ""} key={t} onClick={() => setCabTab(t)}>{t}</button>)}</div>{cabTab === "Команда" && <><div className="cabinetGrid">{team.map((id) => employees.find((e) => e.id === id)).filter(Boolean).map((e) => <div className="cabinetPerson" key={e!.id}><span className="cabinetInitial">{e!.name[0]}</span><div><b>{e!.name}</b><small>{e!.role}</small></div><button onClick={() => setTeam((old) => old.filter((x) => x !== e!.id))}><X size={15}/></button></div>)}</div>{team.length === 0 && <div className="emptyState"><Bot/><h3>Ваша команда пока не собрана</h3><p>Откройте маркетплейс и добавьте первых AI-сотрудников.</p><button className="primary" onClick={() => go("catalog")}>Выбрать сотрудников <ArrowRight/></button></div>}</>}{cabTab === "Избранное" && <div className="marketGrid cabinetMarket">{employees.filter((e) => favorites.includes(e.id)).map(employeeCard)}{favorites.length === 0 && <p className="mutedText">Сохраняйте профили сердечком в каталоге — они появятся здесь.</p>}</div>}{cabTab === "Мои задачи" && <div className="emptyState"><Layers3/><h3>История задач появится здесь</h3><p>Сейчас конструктор работает в демонстрационном режиме. Реальное выполнение задач пока не подключено.</p><button className="secondary" onClick={() => go("builder")}>Открыть конструктор <ArrowRight/></button></div>}</main>}

    {page === "services" && <main className="page wrap"><div className="eyebrow">VEYRA DIGITAL STUDIO</div><h1 className="pageTitle">Цифровые продукты<br/><em>под вашу задачу.</em></h1><p className="lead">Помимо маркетплейса, VEYRA помогает проектировать сайты, личные кабинеты, AI-инструменты и автоматизацию бизнес-процессов.</p><div className="serviceGrid">{[["01","Сайты и магазины","Адаптивные сайты, каталоги и продуктовые страницы."],["02","Личные кабинеты","Пользовательские пространства, роли и рабочие панели."],["03","AI-помощники","Специализированные ассистенты и рабочие сценарии."],["04","Автоматизация","Связка заявок, таблиц, CRM и внутренних процессов."]].map(([n, title, desc]) => <article className="service" key={n}><span>{n}</span><h3>{title}</h3><p>{desc}</p></article>)}</div><div className="contactPanel"><div><h2>Есть идея для проекта?</h2><p>Расскажите о задаче — обсудим реалистичный первый этап.</p></div><a className="primary" href="mailto:hello@veyra.ai?subject=VEYRA%20Studio%20-%20project">Написать студии <ArrowUpRight/></a></div></main>}

    <footer className="footer"><div className="wrap footerInner"><b>VEYRA <span>MARKETPLACE</span></b><p>AI WORK · BUSINESS OUTCOME · PROVENANCE</p><span>© 2026 VEYRA</span></div></footer>

    <button className="viLauncher" onClick={() => setViOpen(!viOpen)} aria-label="Открыть помощника VI"><span className="viOrb"><Bot size={21}/></span><span>VI</span></button>
    {viOpen && <div className="viPanel"><div className="viHeader"><span className="viOrb small"><Bot size={17}/></span><div><b>VI · помощник VEYRA</b><small>Помогаю с выбором и навигацией</small></div><button onClick={() => setViOpen(false)}><X size={17}/></button></div><div className="viMessage">{viAnswer}</div><div className="viQuick">{["Нужен помощник по продажам","Хочу собрать команду","Как работает маркетплейс?"].map((q) => <button key={q} onClick={() => setViQuestion(q)}>{q}</button>)}</div><form className="viInput" onSubmit={(e) => { e.preventDefault(); const q = viQuestion.toLowerCase(); setViAnswer(q.includes("продаж") ? "Посмотрите Васю — менеджера продаж. Он предназначен для работы с лидами и обращениями. Откройте его профиль в маркетплейсе." : q.includes("команд") ? "Откройте раздел «Конструктор», добавьте до шести сотрудников из каталога и опишите задачу. Сейчас это демонстрационный сценарий." : "В маркетплейсе можно изучать профили, искать специалистов, сохранять избранное и собирать команду. Реальные AI-подключения пока не активированы."); setViQuestion(""); }}><input value={viQuestion} onChange={(e) => setViQuestion(e.target.value)} placeholder="Напишите вопрос..."/><button type="submit"><ArrowRight size={16}/></button></form></div>}

    {selected && <div className="modalShade" onClick={() => setSelected(null)}><div className="profileModal" onClick={(e) => e.stopPropagation()}><button className="close" onClick={() => setSelected(null)}><X/></button><div className="profileHero"><div className="profileAvatar"><span>{selected.name[0]}</span><img src={selected.avatar} alt={selected.name} onError={(event) => { event.currentTarget.style.display = "none"; }}/></div><div><div className="eyebrow">{selected.category}{selected.vip ? " · VEYRA SELECT" : ""}</div><h2>{selected.name}</h2><h3>{selected.role}</h3></div></div><p>{selected.task}. Это профиль цифровой роли в каталоге VEYRA. Фактические возможности зависят от настроенных интеграций и прав доступа.</p><div className="profileFacts"><span><ShieldCheck size={15}/> Профиль каталога</span><span><Sparkles size={15}/> Демонстрационный режим</span></div><div className="profileActions"><button className="primary" onClick={() => addToTeam(selected)}>{team.includes(selected.id) ? "Уже в команде" : "Добавить в команду"} <Check/></button><button className="secondary" onClick={() => toggleFavorite(selected.id)}><Heart size={15} fill={favorites.includes(selected.id) ? "currentColor" : "none"}/>{favorites.includes(selected.id) ? "В избранном" : "В избранное"}</button></div>{notice && <p className="notice">{notice}</p>}</div></div>}
  </>;
}

createRoot(document.getElementById("root")!).render(<App/>);

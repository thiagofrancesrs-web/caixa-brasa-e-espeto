// ============================================================
// Caixa Brasa e Espeto — lógica do aplicativo
// Front-end estático + Supabase (login e banco de dados).
// A primeira conta cadastrada vira administradora (trigger no
// banco); cadastros seguintes não ganham acesso. Só e-mails na
// tabela "admins" acessam o caixa (a proteção de verdade é o
// Row Level Security no banco).
// ============================================================

"use strict";

/* ---------- Configuração ---------- */

const config = window.APP_CONFIG || {};
const configOk =
  typeof config.SUPABASE_URL === "string" &&
  config.SUPABASE_URL.startsWith("https://") &&
  !config.SUPABASE_URL.includes("COLE_AQUI") &&
  typeof config.SUPABASE_ANON_KEY === "string" &&
  config.SUPABASE_ANON_KEY.length > 20 &&
  !config.SUPABASE_ANON_KEY.includes("COLE_AQUI");

const supabaseClient =
  configOk && window.supabase
    ? window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY)
    : null;

/* ---------- Estado ---------- */

const state = {
  user: null,
  movements: [], // todas as movimentações, mais recente primeiro
  periodType: "mensal", // diario | semanal | mensal | semestral | anual | tudo
  periodOffset: 0, // 0 = período atual, -1 = anterior, 1 = próximo
  typeFilter: "todos",
  search: "",
  editingId: null,
  formType: "entrada",
};

const PERIODS = [
  { type: "diario", name: "Diário" },
  { type: "semanal", name: "Semanal" },
  { type: "mensal", name: "Mensal" },
  { type: "semestral", name: "Semestral" },
  { type: "anual", name: "Anual" },
  { type: "tudo", name: "Todo o período" },
];

const PAYMENT_LABELS = { dinheiro: "Dinheiro", pix: "Pix", cartao: "Cartão" };

/* ---------- Utilidades ---------- */

const $ = (id) => document.getElementById(id);

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatBRL(cents) {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

// Converte "150", "150,00", "1.234,56" ou "150.50" em centavos.
function parseAmountToCents(text) {
  let value = String(text).trim().replace(/[R$\s]/g, "");
  if (!value) return null;
  if (value.includes(",")) {
    value = value.replaceAll(".", "").replace(",", ".");
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  return Math.round(number * 100);
}

function centsToInput(cents) {
  return (cents / 100).toFixed(2).replace(".", ",");
}

/* Datas: trabalhamos com objetos Date locais, sem horário,
   para não ter problema de fuso. O banco guarda "aaaa-mm-dd". */

function parseDate(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function toDateStr(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDate(date) {
  return date.toLocaleDateString("pt-BR"); // dd/mm/aaaa
}

function addDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

// Semana de segunda a domingo.
function startOfWeek(date) {
  const day = startOfDay(date);
  const weekday = (day.getDay() + 6) % 7; // segunda = 0
  return addDays(day, -weekday);
}

/* ---------- Períodos de levantamento ---------- */

// Retorna { start, end, title } do período pedido.
// start/end são Date (inclusivos). Em "tudo", start/end são null.
function getPeriodRange(type, offset) {
  const today = startOfDay(new Date());

  switch (type) {
    case "diario": {
      const day = addDays(today, offset);
      return { start: day, end: day, title: formatDate(day) };
    }
    case "semanal": {
      const start = addDays(startOfWeek(today), offset * 7);
      const end = addDays(start, 6);
      return {
        start,
        end,
        title: `${formatDate(start)} a ${formatDate(end)}`,
      };
    }
    case "mensal": {
      const start = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
      const monthName = start.toLocaleDateString("pt-BR", {
        month: "long",
        year: "numeric",
      });
      return { start, end, title: capitalize(monthName) };
    }
    case "semestral": {
      // Semestre do calendário: jan–jun (1º) ou jul–dez (2º).
      const currentSemester = today.getMonth() < 6 ? 0 : 1;
      const total = today.getFullYear() * 2 + currentSemester + offset;
      const year = Math.floor(total / 2);
      const semester = total % 2;
      const start = new Date(year, semester * 6, 1);
      const end = new Date(year, semester * 6 + 6, 0);
      return {
        start,
        end,
        title: `${semester + 1}º semestre de ${year} (${formatDate(start)} a ${formatDate(end)})`,
      };
    }
    case "anual": {
      const year = today.getFullYear() + offset;
      return {
        start: new Date(year, 0, 1),
        end: new Date(year, 11, 31),
        title: `Ano de ${year}`,
      };
    }
    default:
      return { start: null, end: null, title: "Todo o período" };
  }
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function movementsInRange(range) {
  if (!range.start) return [...state.movements];
  const startStr = toDateStr(range.start);
  const endStr = toDateStr(range.end);
  return state.movements.filter((m) => m.date >= startStr && m.date <= endStr);
}

function summarize(movements) {
  let entradas = 0;
  let saidas = 0;
  for (const m of movements) {
    if (m.type === "entrada") entradas += m.amount_cents;
    else saidas += m.amount_cents;
  }
  return {
    entradas,
    saidas,
    resultado: entradas - saidas,
    count: movements.length,
  };
}

/* ---------- Tema claro / escuro ---------- */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme-toggle").textContent = theme === "dark" ? "☀️" : "🌙";
  try {
    localStorage.setItem("caixa-tema", theme);
  } catch {
    /* armazenamento indisponível: segue sem salvar */
  }
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem("caixa-tema");
  } catch {
    saved = null;
  }
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved || (prefersDark ? "dark" : "light"));
}

/* ---------- Telas ---------- */

function showScreen(name) {
  $("login-screen").hidden = name !== "login";
  $("unauthorized-screen").hidden = name !== "unauthorized";
  $("app-screen").hidden = name !== "app";
}

function setLoading(isLoading) {
  $("loading").hidden = !isLoading;
}

function showAppError(message) {
  const box = $("app-error");
  box.textContent = message || "";
  box.hidden = !message;
}

/* ---------- Renderização ---------- */

function render() {
  renderBalance();
  renderPeriodCards();
  renderPeriodDetail();
  renderMovementsList();
}

function renderBalance() {
  const totals = summarize(state.movements);
  const balanceEl = $("balance-value");
  balanceEl.textContent = formatBRL(totals.resultado);
  balanceEl.classList.toggle("negative", totals.resultado < 0);
  $("balance-detail").textContent =
    state.movements.length === 0
      ? "Nenhum lançamento ainda. Toque em + Entrada ou − Saída para começar."
      : `Entradas ${formatBRL(totals.entradas)} · Saídas ${formatBRL(totals.saidas)} · ${totals.count} lançamento(s) no total`;
}

function renderPeriodCards() {
  const container = $("period-cards");
  container.innerHTML = PERIODS.map((period) => {
    const range = getPeriodRange(period.type, 0);
    const totals = summarize(movementsInRange(range));
    const rangeLabel =
      period.type === "tudo"
        ? "desde o primeiro lançamento"
        : `${formatDate(range.start)} a ${formatDate(range.end)}`;
    return `
      <button type="button" class="period-card ${state.periodType === period.type ? "is-active" : ""}"
              data-period="${period.type}" role="tab"
              aria-selected="${state.periodType === period.type}">
        <span class="period-name">${period.name}</span>
        <span class="period-range">${rangeLabel}</span>
        <span class="period-result ${totals.resultado < 0 ? "text-saida" : "text-entrada"}">${formatBRL(totals.resultado)}</span>
        <span class="period-lines">Entradas ${formatBRL(totals.entradas)}</span>
        <span class="period-lines">Saídas ${formatBRL(totals.saidas)}</span>
        <span class="period-lines">${totals.count} lançamento(s)</span>
      </button>`;
  }).join("");

  container.querySelectorAll("[data-period]").forEach((button) => {
    button.addEventListener("click", () => {
      state.periodType = button.dataset.period;
      state.periodOffset = 0;
      render();
    });
  });
}

function renderPeriodDetail() {
  const range = getPeriodRange(state.periodType, state.periodOffset);
  const totals = summarize(movementsInRange(range));

  $("period-title").textContent = range.title;
  $("period-prev").disabled = state.periodType === "tudo";
  $("period-next").disabled =
    state.periodType === "tudo" || state.periodOffset >= 0;

  $("summary-entradas").textContent = formatBRL(totals.entradas);
  $("summary-saidas").textContent = formatBRL(totals.saidas);
  const resultEl = $("summary-resultado");
  resultEl.textContent = formatBRL(totals.resultado);
  resultEl.className = totals.resultado < 0 ? "text-saida" : "text-entrada";
  $("summary-count").textContent = String(totals.count);

  // Comparação com o período anterior equivalente.
  const comparisonEl = $("period-comparison");
  if (state.periodType === "tudo") {
    comparisonEl.textContent = "";
  } else {
    const previous = summarize(
      movementsInRange(getPeriodRange(state.periodType, state.periodOffset - 1))
    );
    const diff = totals.resultado - previous.resultado;
    const arrow = diff > 0 ? "▲" : diff < 0 ? "▼" : "=";
    comparisonEl.textContent =
      `Período anterior: resultado de ${formatBRL(previous.resultado)} ` +
      `(${arrow} ${formatBRL(Math.abs(diff))} em relação a ele)`;
  }

  renderChart();
  renderSourceSummary(movementsInRange(range));
}

// Monta os "baldes" do gráfico conforme o período escolhido.
function chartBuckets() {
  const today = startOfDay(new Date());
  const buckets = [];

  const pushBucket = (label, start, end) =>
    buckets.push({ label, startStr: toDateStr(start), endStr: toDateStr(end) });

  switch (state.periodType) {
    case "diario": {
      $("chart-title").textContent = "Últimos 14 dias";
      const end = addDays(today, state.periodOffset);
      for (let i = 13; i >= 0; i--) {
        const day = addDays(end, -i);
        pushBucket(
          day.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
          day,
          day
        );
      }
      break;
    }
    case "semanal": {
      $("chart-title").textContent = "Últimas 8 semanas";
      const currentStart = addDays(startOfWeek(today), state.periodOffset * 7);
      for (let i = 7; i >= 0; i--) {
        const start = addDays(currentStart, -i * 7);
        pushBucket(
          start.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
          start,
          addDays(start, 6)
        );
      }
      break;
    }
    case "semestral": {
      $("chart-title").textContent = "Últimos 4 semestres";
      for (let i = 3; i >= 0; i--) {
        const range = getPeriodRange("semestral", state.periodOffset - i);
        const semester = range.start.getMonth() < 6 ? 1 : 2;
        pushBucket(`${semester}º/${range.start.getFullYear()}`, range.start, range.end);
      }
      break;
    }
    case "anual": {
      $("chart-title").textContent = "Últimos 5 anos";
      for (let i = 4; i >= 0; i--) {
        const range = getPeriodRange("anual", state.periodOffset - i);
        pushBucket(String(range.start.getFullYear()), range.start, range.end);
      }
      break;
    }
    default: {
      // mensal e tudo: últimos 12 meses
      $("chart-title").textContent = "Últimos 12 meses";
      const offset = state.periodType === "mensal" ? state.periodOffset : 0;
      for (let i = 11; i >= 0; i--) {
        const range = getPeriodRange("mensal", offset - i);
        pushBucket(
          range.start
            .toLocaleDateString("pt-BR", { month: "short" })
            .replace(".", ""),
          range.start,
          range.end
        );
      }
    }
  }
  return buckets;
}

function renderChart() {
  const chart = $("chart");
  const buckets = chartBuckets().map((bucket) => {
    const inBucket = state.movements.filter(
      (m) => m.date >= bucket.startStr && m.date <= bucket.endStr
    );
    return { ...bucket, ...summarize(inBucket) };
  });

  const max = Math.max(...buckets.flatMap((b) => [b.entradas, b.saidas]), 0);
  if (max === 0) {
    chart.innerHTML = `<p class="chart-empty">Sem movimentações para mostrar no gráfico ainda.</p>`;
    return;
  }

  chart.innerHTML = buckets
    .map((bucket) => {
      const heightEntrada = Math.max(2, Math.round((bucket.entradas / max) * 130));
      const heightSaida = Math.max(2, Math.round((bucket.saidas / max) * 130));
      return `
        <div class="chart-group">
          <div class="chart-bars">
            <div class="chart-bar entrada" style="height:${heightEntrada}px"
                 title="${escapeHtml(bucket.label)} — Entradas: ${formatBRL(bucket.entradas)}"></div>
            <div class="chart-bar saida" style="height:${heightSaida}px"
                 title="${escapeHtml(bucket.label)} — Saídas: ${formatBRL(bucket.saidas)}"></div>
          </div>
          <span class="chart-label">${escapeHtml(bucket.label)}</span>
        </div>`;
    })
    .join("");
}

function renderSourceSummary(movements) {
  const container = $("source-summary");
  if (movements.length === 0) {
    container.innerHTML = `<p class="comparison">Nenhuma movimentação neste período.</p>`;
    return;
  }

  const bySource = new Map();
  for (const m of movements) {
    const key = m.source_destination.trim();
    if (!bySource.has(key)) bySource.set(key, { entradas: 0, saidas: 0, count: 0 });
    const entry = bySource.get(key);
    if (m.type === "entrada") entry.entradas += m.amount_cents;
    else entry.saidas += m.amount_cents;
    entry.count += 1;
  }

  const rows = [...bySource.entries()]
    .sort((a, b) => b[1].entradas + b[1].saidas - (a[1].entradas + a[1].saidas))
    .map(([source, values]) => {
      const net = values.entradas - values.saidas;
      return `
        <div class="source-row">
          <div>
            <strong>${escapeHtml(source)}</strong>
            <small>${values.count} lançamento(s)</small>
          </div>
          <div class="source-values">
            ${values.entradas ? `<span class="text-entrada">+ ${formatBRL(values.entradas)}</span><br>` : ""}
            ${values.saidas ? `<span class="text-saida">− ${formatBRL(values.saidas)}</span><br>` : ""}
            <small>Saldo: ${formatBRL(net)}</small>
          </div>
        </div>`;
    })
    .join("");

  container.innerHTML = rows;
}

function filteredMovements() {
  const range = getPeriodRange(state.periodType, state.periodOffset);
  let list = movementsInRange(range);

  if (state.typeFilter !== "todos") {
    list = list.filter((m) => m.type === state.typeFilter);
  }

  const term = state.search.trim().toLowerCase();
  if (term) {
    list = list.filter((m) =>
      [m.source_destination, m.category, PAYMENT_LABELS[m.payment_method] || ""]
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  }

  // Mais recente primeiro (data, depois horário de criação).
  return list.sort((a, b) =>
    a.date === b.date
      ? String(b.created_at).localeCompare(String(a.created_at))
      : b.date.localeCompare(a.date)
  );
}

function renderMovementsList() {
  const container = $("movements-list");
  const list = filteredMovements();

  if (state.movements.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">🧾</span>
        <strong>O caixa está zerado.</strong>
        <p>Toque em <strong>+ Entrada</strong> para registrar a primeira venda
           ou em <strong>− Saída</strong> para registrar a primeira despesa.</p>
      </div>`;
    return;
  }

  if (list.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <span class="empty-icon" aria-hidden="true">🔍</span>
        <strong>Nada encontrado neste período.</strong>
        <p>Tente outro período, limpe a busca ou mude o filtro de entradas/saídas.</p>
      </div>`;
    return;
  }

  // Agrupa por dia, mantendo a ordem (mais recente primeiro).
  const groups = new Map();
  for (const m of list) {
    if (!groups.has(m.date)) groups.set(m.date, []);
    groups.get(m.date).push(m);
  }

  container.innerHTML = [...groups.entries()]
    .map(([dateStr, dayMovements]) => {
      const dayTotals = summarize(dayMovements);
      const weekday = parseDate(dateStr).toLocaleDateString("pt-BR", {
        weekday: "long",
      });
      const items = dayMovements
        .map((m) => {
          const isEntrada = m.type === "entrada";
          return `
            <article class="movement">
              <div class="movement-main">
                <strong>${escapeHtml(m.source_destination)}</strong>
                <span class="badge ${isEntrada ? "badge-entrada" : "badge-saida"}">
                  ${isEntrada ? "Entrada" : "Saída"}
                </span>
                <small>
                  ${escapeHtml(m.category)} ·
                  ${PAYMENT_LABELS[m.payment_method] || escapeHtml(m.payment_method)} ·
                  ${formatDate(parseDate(m.date))}
                  ${m.created_by ? ` · lançado por ${escapeHtml(m.created_by)}` : ""}
                </small>
              </div>
              <div class="movement-side">
                <span class="movement-amount ${isEntrada ? "text-entrada" : "text-saida"}">
                  ${isEntrada ? "+" : "−"} ${formatBRL(m.amount_cents)}
                </span>
                <div class="movement-actions">
                  <button type="button" class="btn" data-edit="${m.id}">Editar</button>
                  <button type="button" class="btn" data-delete="${m.id}">Apagar</button>
                </div>
              </div>
            </article>`;
        })
        .join("");

      return `
        <section class="day-group">
          <div class="day-title">
            <span>${formatDate(parseDate(dateStr))} · ${capitalize(weekday)}</span>
            <span class="${dayTotals.resultado < 0 ? "text-saida" : "text-entrada"}">
              ${formatBRL(dayTotals.resultado)}
            </span>
          </div>
          ${items}
        </section>`;
    })
    .join("");

  container.querySelectorAll("[data-edit]").forEach((button) => {
    button.addEventListener("click", () => openEditDialog(button.dataset.edit));
  });
  container.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener("click", () => deleteMovement(button.dataset.delete));
  });
}

/* ---------- Formulário de lançamento ---------- */

function setFormType(type) {
  state.formType = type;
  $("type-entrada").classList.toggle("is-active", type === "entrada");
  $("type-saida").classList.toggle("is-active", type === "saida");
  $("field-source-label").textContent =
    type === "entrada" ? "De onde entrou" : "Para onde saiu";
  $("field-source").placeholder =
    type === "entrada" ? "Ex.: Vendas do balcão" : "Ex.: Açougue — compra de carne";
}

function openNewDialog(type) {
  state.editingId = null;
  $("dialog-title").textContent =
    type === "entrada" ? "Nova entrada" : "Nova saída";
  $("movement-form").reset();
  $("field-date").value = toDateStr(new Date());
  $("field-category").value = type === "entrada" ? "Vendas" : "";
  $("form-error").hidden = true;
  setFormType(type);
  $("movement-dialog").showModal();
  $("field-amount").focus();
}

function openEditDialog(id) {
  const movement = state.movements.find((m) => m.id === id);
  if (!movement) return;
  state.editingId = id;
  $("dialog-title").textContent = "Editar lançamento";
  $("field-amount").value = centsToInput(movement.amount_cents);
  $("field-date").value = movement.date;
  $("field-source").value = movement.source_destination;
  $("field-payment").value = movement.payment_method;
  $("field-category").value = movement.category;
  $("form-error").hidden = true;
  setFormType(movement.type);
  $("movement-dialog").showModal();
}

async function saveMovement(event) {
  event.preventDefault();

  const amountCents = parseAmountToCents($("field-amount").value);
  const date = $("field-date").value;
  const source = $("field-source").value.trim();
  const category = $("field-category").value.trim() || "Outros";
  const errorBox = $("form-error");

  const showError = (message) => {
    errorBox.textContent = message;
    errorBox.hidden = false;
  };

  if (!amountCents) return showError("Informe um valor válido, maior que zero. Ex.: 150,00");
  if (!date) return showError("Informe a data do lançamento.");
  if (!source) {
    return showError(
      state.formType === "entrada"
        ? "Informe de onde entrou esse valor."
        : "Informe para onde saiu esse valor."
    );
  }

  const payload = {
    type: state.formType,
    amount_cents: amountCents,
    date,
    source_destination: source,
    payment_method: $("field-payment").value,
    category,
  };

  const saveButton = $("dialog-save");
  saveButton.disabled = true;
  setLoading(true);

  let result;
  if (state.editingId) {
    result = await supabaseClient
      .from("movements")
      .update(payload)
      .eq("id", state.editingId);
  } else {
    result = await supabaseClient
      .from("movements")
      .insert({ ...payload, created_by: state.user?.email || null });
  }

  saveButton.disabled = false;
  setLoading(false);

  if (result.error) {
    return showError(
      "Não foi possível salvar. Verifique sua internet e tente de novo. " +
        `(${result.error.message})`
    );
  }

  $("movement-dialog").close();
  await loadMovements();
}

async function deleteMovement(id) {
  const movement = state.movements.find((m) => m.id === id);
  if (!movement) return;

  const description =
    `${movement.type === "entrada" ? "Entrada" : "Saída"} de ` +
    `${formatBRL(movement.amount_cents)} — ${movement.source_destination} ` +
    `(${formatDate(parseDate(movement.date))})`;

  if (!window.confirm(`Apagar este lançamento?\n\n${description}\n\nEssa ação não pode ser desfeita.`)) {
    return;
  }

  setLoading(true);
  const { error } = await supabaseClient.from("movements").delete().eq("id", id);
  setLoading(false);

  if (error) {
    showAppError(`Não foi possível apagar o lançamento. (${error.message})`);
    return;
  }
  showAppError("");
  await loadMovements();
}

/* ---------- Exportação CSV ---------- */

function exportCsv() {
  const list = filteredMovements();
  if (list.length === 0) {
    showAppError("Não há movimentações neste período para exportar.");
    return;
  }
  showAppError("");

  const escapeCsv = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const lines = [
    ["Data", "Tipo", "Valor (R$)", "Origem/Destino", "Forma de pagamento", "Categoria", "Lançado por"].join(";"),
    ...list.map((m) =>
      [
        formatDate(parseDate(m.date)),
        m.type === "entrada" ? "Entrada" : "Saída",
        (m.amount_cents / 100).toFixed(2).replace(".", ","),
        escapeCsv(m.source_destination),
        PAYMENT_LABELS[m.payment_method] || m.payment_method,
        escapeCsv(m.category),
        escapeCsv(m.created_by || ""),
      ].join(";")
    ),
  ];

  // BOM no início para o Excel abrir os acentos corretamente.
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `caixa-brasa-e-espeto-${state.periodType}-${toDateStr(new Date())}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/* ---------- Dados (Supabase) ---------- */

async function loadMovements() {
  setLoading(true);

  // Busca em lotes de 1.000 (limite padrão do Supabase por consulta)
  // para o saldo e os levantamentos incluírem TODOS os lançamentos.
  const all = [];
  const pageSize = 1000;
  let error = null;
  for (let from = 0; ; from += pageSize) {
    const result = await supabaseClient
      .from("movements")
      .select("*")
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, from + pageSize - 1);
    if (result.error) {
      error = result.error;
      break;
    }
    all.push(...(result.data || []));
    if (!result.data || result.data.length < pageSize) break;
  }
  setLoading(false);

  if (error) {
    showAppError(
      "Não foi possível carregar as movimentações. Verifique sua internet " +
        `e tente recarregar a página. (${error.message})`
    );
    return;
  }

  showAppError("");
  state.movements = all;
  render();
}

// Confere se o e-mail logado está na tabela de administradores.
// A política de RLS permite ao usuário ver apenas a própria linha.
async function checkIsAdmin(email) {
  const { data, error } = await supabaseClient
    .from("admins")
    .select("email")
    .ilike("email", email)
    .maybeSingle();
  if (error) return false;
  return Boolean(data);
}

/* ---------- Login / cadastro / logout ---------- */

// null = ainda não sabemos; true/false = resposta do banco.
// Se a chamada falhar, mantemos o cadastro visível: quem decide
// de verdade é o trigger no banco (só a 1ª conta vira admin).
let adminExists = null;

function setAuthMode(mode) {
  if (mode === "signup" && adminExists) mode = "login";
  const isLogin = mode === "login";
  $("login-form").hidden = !isLogin;
  $("signup-form").hidden = isLogin;
  $("tab-login").classList.toggle("is-active", isLogin);
  $("tab-signup").classList.toggle("is-active", !isLogin);
  $("tab-login").setAttribute("aria-pressed", String(isLogin));
  $("tab-signup").setAttribute("aria-pressed", String(!isLogin));
}

// Pergunta ao banco (RPC admin_exists) se já há administrador.
// A função retorna só true/false, sem vazar nenhum e-mail.
async function refreshAdminExists() {
  if (!supabaseClient) return;
  try {
    const { data, error } = await supabaseClient.rpc("admin_exists");
    if (error) return; // sem quebrar a tela de login
    adminExists = data === true;
  } catch {
    return;
  }
  $("admin-exists-notice").hidden = !adminExists;
  $("tab-signup").disabled = adminExists;
  if (adminExists) setAuthMode("login");
}

async function handleSession(session) {
  if (!session?.user) {
    state.user = null;
    state.movements = [];
    showScreen("login");
    refreshAdminExists();
    return;
  }

  state.user = session.user;
  setLoading(true);
  const isAdmin = await checkIsAdmin(session.user.email);
  setLoading(false);

  if (!isAdmin) {
    $("unauthorized-email").textContent = session.user.email;
    showScreen("unauthorized");
    return;
  }

  $("user-email").textContent = session.user.email;
  showScreen("app");
  await loadMovements();
}

async function handleLogin(event) {
  event.preventDefault();
  const errorBox = $("login-error");
  errorBox.hidden = true;
  $("login-success").hidden = true;

  if (!supabaseClient) {
    $("config-error").hidden = false;
    return;
  }

  const email = $("login-email").value.trim();
  const password = $("login-password").value;
  if (!email || !password) {
    errorBox.textContent = "Preencha o e-mail e a senha.";
    errorBox.hidden = false;
    return;
  }

  const button = $("login-button");
  button.disabled = true;
  button.textContent = "Entrando…";

  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email,
    password,
  });

  button.disabled = false;
  button.textContent = "Entrar";

  if (error) {
    errorBox.textContent = /not confirmed/i.test(error.message || "")
      ? "Seu e-mail ainda não foi confirmado. Abra a caixa de entrada " +
        "(e a pasta de spam), clique no link de confirmação e depois entre."
      : "E-mail ou senha incorretos. Confira os dados e tente de novo. " +
        "Se esqueceu a senha, peça para redefinir no painel do Supabase " +
        "(Authentication > Users).";
    errorBox.hidden = false;
    return;
  }

  await handleSession(data.session);
}

// Cadastro da administradora. A regra "só a primeira conta vira
// admin" é aplicada por um trigger no banco (schema.sql), não
// aqui: este código apenas cria a conta no Supabase Auth.
async function handleSignup(event) {
  event.preventDefault();
  const errorBox = $("signup-error");
  errorBox.hidden = true;

  if (!supabaseClient) {
    $("config-error").hidden = false;
    return;
  }

  const name = $("signup-name").value.trim();
  const email = $("signup-email").value.trim();
  const password = $("signup-password").value;
  const confirmation = $("signup-password-confirm").value;

  const fail = (message) => {
    errorBox.textContent = message;
    errorBox.hidden = false;
  };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail("Informe um e-mail válido para o administrador.");
    return;
  }
  if (password.length < 6) {
    fail("A senha precisa ter pelo menos 6 caracteres.");
    return;
  }
  if (password !== confirmation) {
    fail("As senhas não conferem. Digite a mesma senha nos dois campos.");
    return;
  }

  const button = $("signup-button");
  button.disabled = true;
  button.textContent = "Cadastrando…";

  const options = { data: name ? { name } : {} };
  if (/^https?:$/.test(window.location.protocol)) {
    // Para onde o link de confirmação de e-mail deve voltar.
    options.emailRedirectTo = window.location.origin + window.location.pathname;
  }

  const { data, error } = await supabaseClient.auth.signUp({
    email,
    password,
    options,
  });

  button.disabled = false;
  button.textContent = "Cadastrar administrador";
  $("signup-password").value = "";
  $("signup-password-confirm").value = "";

  if (error) {
    const message = error.message || "";
    if (/already registered|already exists/i.test(message)) {
      fail("Este e-mail já tem cadastro. Use a aba Entrar.");
    } else if (/signups? (are )?disabled|not allowed/i.test(message)) {
      fail(
        "Novos cadastros estão desativados neste aplicativo. " +
          "Se você já se cadastrou, entre pela aba Entrar."
      );
    } else if (/password/i.test(message)) {
      fail("Senha recusada: use pelo menos 6 caracteres, de preferência misturando letras e números.");
    } else if (/rate limit|too many/i.test(message)) {
      fail("Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.");
    } else {
      fail(`Não foi possível cadastrar. Tente de novo. (${message})`);
    }
    return;
  }

  // Com confirmação de e-mail ativa, cadastrar um e-mail que já
  // existe retorna um usuário sem identidades (proteção do
  // Supabase contra enumeração de e-mails).
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    fail("Este e-mail já tem cadastro. Use a aba Entrar.");
    return;
  }

  refreshAdminExists();

  if (data.session) {
    // Sem confirmação de e-mail: já entra direto (se for a
    // primeira conta, o trigger já a tornou administradora).
    await handleSession(data.session);
    return;
  }

  // Confirmação de e-mail ativa: ainda não há sessão.
  setAuthMode("login");
  $("login-email").value = email;
  const successBox = $("login-success");
  successBox.textContent =
    `Cadastro recebido! Enviamos um link de confirmação para ${email}. ` +
    "Clique no link (confira também a pasta de spam) e depois entre " +
    "com seu e-mail e senha.";
  successBox.hidden = false;
}

async function handleLogout() {
  if (supabaseClient) await supabaseClient.auth.signOut();
  state.user = null;
  state.movements = [];
  setAuthMode("login");
  showScreen("login");
  refreshAdminExists();
}

/* ---------- Inicialização ---------- */

function bindEvents() {
  $("login-form").addEventListener("submit", handleLogin);
  $("signup-form").addEventListener("submit", handleSignup);
  $("tab-login").addEventListener("click", () => setAuthMode("login"));
  $("tab-signup").addEventListener("click", () => setAuthMode("signup"));
  $("logout-button").addEventListener("click", handleLogout);
  $("unauthorized-logout").addEventListener("click", handleLogout);

  $("theme-toggle").addEventListener("click", () => {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  $("add-entrada").addEventListener("click", () => openNewDialog("entrada"));
  $("add-saida").addEventListener("click", () => openNewDialog("saida"));

  $("type-entrada").addEventListener("click", () => setFormType("entrada"));
  $("type-saida").addEventListener("click", () => setFormType("saida"));
  $("movement-form").addEventListener("submit", saveMovement);
  $("dialog-cancel").addEventListener("click", () => $("movement-dialog").close());

  $("period-prev").addEventListener("click", () => {
    state.periodOffset -= 1;
    render();
  });
  $("period-next").addEventListener("click", () => {
    if (state.periodOffset < 0) state.periodOffset += 1;
    render();
  });

  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      state.typeFilter = button.dataset.filter;
      document
        .querySelectorAll("[data-filter]")
        .forEach((b) => b.classList.toggle("is-active", b === button));
      renderMovementsList();
    });
  });

  $("search-input").addEventListener("input", (event) => {
    state.search = event.target.value;
    renderMovementsList();
  });

  $("export-csv").addEventListener("click", exportCsv);
}

async function init() {
  initTheme();
  bindEvents();

  if (!configOk || !supabaseClient) {
    // Sem configuração: mostra só o login com o aviso claro.
    $("config-error").hidden = false;
    $("login-button").disabled = true;
    $("signup-button").disabled = true;
    $("tab-signup").disabled = true;
    showScreen("login");
    return;
  }

  setLoading(true);
  const { data } = await supabaseClient.auth.getSession();
  setLoading(false);
  await handleSession(data.session);

  // Mantém a tela certa se a sessão expirar ou for encerrada.
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") handleSession(null);
    if (event === "TOKEN_REFRESHED" && session) state.user = session.user;
  });
}

document.addEventListener("DOMContentLoaded", init);

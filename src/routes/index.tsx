import { $, component$, useStore, useVisibleTask$ } from "@builder.io/qwik";
import type { DocumentHead } from "@builder.io/qwik-city";
import {
  DEFAULT_FORM,
  PRODUCT_SIGNALS,
  REGIONS,
  TIERS,
  formatCurrency,
  formatTime,
  getReservationTotal,
  getTier,
  loadTickets,
  makeLog,
  makeTicket,
  saveTickets,
  simulateReservationSync,
  validateReservation,
} from "~/lib/order-pulse";
import type {
  ReservationForm,
  ReservationStatus,
  ReservationTicket,
  PulseLog,
} from "~/lib/order-pulse";

function getStatusLabel(status: ReservationStatus): string {
  const labels: Record<ReservationStatus, string> = {
    draft: "Draft",
    syncing: "Syncing",
    confirmed: "Reserved",
    failed: "Retry",
  };

  return labels[status];
}

function getStatusClass(status: ReservationStatus): string {
  const classes: Record<ReservationStatus, string> = {
    draft: "border-graphite/20 bg-paper text-graphite",
    syncing: "border-honey bg-honey text-graphite",
    confirmed: "border-moss bg-moss text-paper",
    failed: "border-clay bg-clay text-paper",
  };

  return classes[status];
}

export default component$(() => {
  const state = useStore({
    form: { ...DEFAULT_FORM } as ReservationForm,
    tickets: [] as ReservationTicket[],
    logs: [
      makeLog(
        "Reservation desk ready",
        "The product story is static until the reserve action is used.",
        "draft",
      ),
      makeLog(
        "Optimistic lane open",
        "New receipts appear immediately and sync after the interface responds.",
        "draft",
      ),
    ] as PulseLog[],
    error: "",
    simulateFailure: false,
  });

  // Browser restore is intentionally client-only; the reservation table still renders statically.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    const restored = loadTickets();

    if (restored.length > 0) {
      state.tickets = restored;
      state.logs = [
        makeLog(
          "Receipts restored",
          `${restored.length} local reservation receipt${restored.length === 1 ? "" : "s"} resumed.`,
          "confirmed",
        ),
        ...state.logs,
      ].slice(0, 5);
    }
  });

  const pushLog$ = $(
    (label: string, detail: string, status: ReservationStatus) => {
      state.logs = [makeLog(label, detail, status), ...state.logs].slice(0, 5);
    },
  );

  const syncTicket$ = $(async (ticketId: string, shouldFail: boolean) => {
    try {
      await simulateReservationSync(shouldFail);

      state.tickets = state.tickets.map((ticket) =>
        ticket.id === ticketId
          ? {
              ...ticket,
              status: "confirmed",
              updatedAt: new Date().toISOString(),
            }
          : ticket,
      );
      saveTickets(state.tickets);
      await pushLog$(
        "Remote pulse confirmed",
        "The optimistic receipt is now marked reserved by the mock sync.",
        "confirmed",
      );
    } catch (error) {
      state.tickets = state.tickets.map((ticket) =>
        ticket.id === ticketId
          ? {
              ...ticket,
              status: "failed",
              updatedAt: new Date().toISOString(),
            }
          : ticket,
      );
      saveTickets(state.tickets);
      await pushLog$(
        "Receipt held locally",
        error instanceof Error
          ? error.message
          : "The receipt stayed visible and can be retried.",
        "failed",
      );
    }
  });

  const reserve$ = $(async () => {
    const validationError = validateReservation(state.form);
    state.error = validationError ?? "";

    if (validationError) {
      await pushLog$("Form check", validationError, "failed");
      return;
    }

    const ticket = makeTicket(state.form, state.tickets.length);
    state.tickets = [ticket, ...state.tickets];
    saveTickets(state.tickets);
    await pushLog$(
      "Optimistic receipt",
      `${getTier(ticket.tier).label} appeared in the receipt stack before sync completed.`,
      "syncing",
    );

    const shouldFail = state.simulateFailure;
    state.form = {
      ...DEFAULT_FORM,
      tier: state.form.tier,
      deliveryRegion: state.form.deliveryRegion,
    };
    state.simulateFailure = false;
    await syncTicket$(ticket.id, shouldFail);
  });

  const retryTicket$ = $(async (ticketId: string) => {
    state.tickets = state.tickets.map((ticket) =>
      ticket.id === ticketId
        ? {
            ...ticket,
            status: "syncing",
            attempts: ticket.attempts + 1,
            updatedAt: new Date().toISOString(),
          }
        : ticket,
    );
    saveTickets(state.tickets);
    await pushLog$(
      "Retry queued",
      "The receipt moved back to syncing without losing its place.",
      "syncing",
    );
    await syncTicket$(ticketId, false);
  });

  const clearTickets$ = $(() => {
    state.tickets = [];
    saveTickets([]);
    state.logs = [
      makeLog(
        "Local stack cleared",
        "All browser receipts were removed.",
        "draft",
      ),
      ...state.logs,
    ].slice(0, 5);
  });

  const selectedTier = getTier(state.form.tier);
  const currentTotal = getReservationTotal(state.form);
  const confirmedCount = state.tickets.filter(
    (ticket) => ticket.status === "confirmed",
  ).length;
  const failedCount = state.tickets.filter(
    (ticket) => ticket.status === "failed",
  ).length;

  return (
    <main class="bg-paper text-graphite min-h-screen overflow-x-hidden">
      <section class="mx-auto grid min-h-screen max-w-[1480px] grid-cols-1 gap-5 px-4 py-5 lg:grid-cols-[minmax(16rem,0.82fr)_minmax(0,1.34fr)] xl:grid-cols-[minmax(17rem,0.72fr)_minmax(0,1.32fr)_minmax(18rem,0.78fr)]">
        <aside class="border-graphite bg-graphite text-paper order-2 flex flex-col justify-between rounded-[2.3rem] border p-5 shadow-[12px_12px_0_rgba(31,35,29,0.16)] lg:order-1">
          <div>
            <p class="text-honey font-mono text-xs tracking-[0.36em] uppercase">
              Orderpulse
            </p>
            <h1 class="mt-5 text-4xl leading-[0.88] font-black tracking-[-0.08em] sm:text-5xl xl:text-6xl">
              Reserve before the backend blinks.
            </h1>
            <p class="text-paper/70 mt-6 text-base leading-7">
              A minimal Qwik pre-order desk: product information stays static,
              while the reservation receipt appears instantly and syncs
              afterward.
            </p>
          </div>

          <div class="mt-8 grid gap-3">
            {PRODUCT_SIGNALS.map((signal) => (
              <div
                key={signal.label}
                class="border-paper/12 flex items-center justify-between border-b pb-3"
              >
                <span class="text-paper/45 font-mono text-[11px] tracking-[0.2em] uppercase">
                  {signal.label}
                </span>
                <span class="text-honey text-sm font-bold">{signal.value}</span>
              </div>
            ))}
          </div>
        </aside>

        <section class="order-1 grid gap-5 lg:order-2">
          <div class="border-graphite bg-cream relative min-h-[31rem] overflow-hidden rounded-[2.2rem] border shadow-[10px_10px_0_rgba(31,35,29,0.13)] sm:min-h-[34rem] sm:rounded-[2.6rem] sm:shadow-[16px_16px_0_rgba(31,35,29,0.13)]">
            <div class="availability-strip border-graphite bg-honey text-graphite absolute top-4 right-4 left-4 z-10 border-y px-4 py-2 text-center font-mono text-[10px] leading-5 tracking-[0.18em] uppercase sm:top-12 sm:right-auto sm:-left-8 sm:w-[34rem] sm:-rotate-12 sm:px-8 sm:py-3 sm:text-xs sm:tracking-[0.32em]">
              Batch 03 opens soon · 42 units staged · reservation desk live
            </div>

            <div class="border-graphite bg-paper absolute top-10 right-10 hidden rounded-full border px-4 py-2 font-mono text-xs tracking-[0.26em] uppercase sm:block">
              static product shell
            </div>

            <div class="grid h-full place-items-center px-4 py-16 sm:px-5 sm:py-20">
              <article class="product-card border-graphite bg-paper relative w-full max-w-xl rounded-[2rem] border p-4 shadow-[8px_8px_0_#1f231d] sm:rounded-[2.4rem] sm:p-6 sm:shadow-[14px_14px_0_#1f231d]">
                <div class="border-graphite aspect-[4/3] rounded-[1.5rem] border bg-[radial-gradient(circle_at_50%_35%,rgba(234,179,74,0.5),transparent_9rem),linear-gradient(135deg,#dfe7d4,#f8f1df)] p-4 sm:rounded-[1.8rem] sm:p-5">
                  <div class="border-graphite/35 grid h-full place-items-center rounded-[1.1rem] border border-dashed sm:rounded-[1.3rem]">
                    <div class="border-graphite bg-moss h-24 w-24 rounded-[1.6rem] border shadow-[6px_6px_0_#1f231d] sm:h-32 sm:w-32 sm:rounded-[2rem] sm:shadow-[8px_8px_0_#1f231d]" />
                  </div>
                </div>

                <div class="mt-6 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p class="text-graphite/45 font-mono text-xs tracking-[0.28em] uppercase">
                      preorder object
                    </p>
                    <h2 class="mt-2 text-4xl leading-none font-black tracking-[-0.06em]">
                      Pulse Crate
                    </h2>
                    <p class="text-graphite/65 mt-3 max-w-sm text-sm leading-6">
                      A fictional launch kit for teams who want a calm
                      reservation surface, visible feedback, and no
                      spinner-first checkout.
                    </p>
                  </div>
                  <div class="border-graphite bg-honey self-start rounded-[1.4rem] border px-4 py-3 text-left sm:self-auto sm:text-right">
                    <p class="font-mono text-[11px] tracking-[0.2em] uppercase">
                      from
                    </p>
                    <p class="text-3xl font-black">
                      {formatCurrency(TIERS[0].price)}
                    </p>
                  </div>
                </div>
              </article>
            </div>
          </div>

          <form
            preventdefault:submit
            onSubmit$={reserve$}
            class="border-graphite grid gap-4 rounded-[2.3rem] border bg-white p-5 shadow-[10px_10px_0_rgba(31,35,29,0.13)]"
          >
            <div class="grid gap-4">
              <label class="grid gap-2">
                <span class="text-graphite/45 font-mono text-xs tracking-[0.24em] uppercase">
                  Receipt email
                </span>
                <input
                  type="email"
                  class="border-graphite/20 bg-paper focus:border-graphite rounded-2xl border px-4 py-3 outline-none"
                  placeholder="you@studio.dev"
                  value={state.form.email}
                  onInput$={(_, target) => (state.form.email = target.value)}
                />
              </label>

              <div class="grid gap-2 sm:grid-cols-3">
                {TIERS.map((tier) => (
                  <button
                    key={tier.key}
                    type="button"
                    onClick$={() => (state.form.tier = tier.key)}
                    class={`rounded-2xl border px-4 py-3 text-left transition ${
                      state.form.tier === tier.key
                        ? "border-graphite bg-graphite text-paper"
                        : "border-graphite/20 bg-paper hover:border-graphite"
                    }`}
                  >
                    <span class="block text-sm font-black">{tier.label}</span>
                    <span class="mt-1 block text-xs opacity-65">
                      {tier.capacity}
                    </span>
                    <span class="mt-3 block font-mono text-xs">
                      {formatCurrency(tier.price)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div class="grid gap-4">
              <div class="grid gap-3 sm:grid-cols-[1fr_7rem]">
                <label class="grid gap-2">
                  <span class="text-graphite/45 font-mono text-xs tracking-[0.24em] uppercase">
                    Region
                  </span>
                  <select
                    class="border-graphite/20 bg-paper focus:border-graphite rounded-2xl border px-4 py-3 outline-none"
                    value={state.form.deliveryRegion}
                    onChange$={(_, target) =>
                      (state.form.deliveryRegion = target.value)
                    }
                  >
                    {REGIONS.map((region) => (
                      <option key={region} value={region}>
                        {region}
                      </option>
                    ))}
                  </select>
                </label>

                <label class="grid gap-2">
                  <span class="text-graphite/45 font-mono text-xs tracking-[0.24em] uppercase">
                    Qty
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={9}
                    class="border-graphite/20 bg-paper focus:border-graphite rounded-2xl border px-4 py-3 outline-none"
                    value={state.form.quantity}
                    onInput$={(_, target) =>
                      (state.form.quantity = Number(target.value))
                    }
                  />
                </label>
              </div>

              <label class="grid gap-2">
                <span class="text-graphite/45 font-mono text-xs tracking-[0.24em] uppercase">
                  Note
                </span>
                <input
                  class="border-graphite/20 bg-paper focus:border-graphite rounded-2xl border px-4 py-3 outline-none"
                  placeholder="Hold near launch week"
                  value={state.form.notes}
                  onInput$={(_, target) => (state.form.notes = target.value)}
                />
              </label>
            </div>

            <div class="grid gap-3 sm:grid-cols-[1fr_auto]">
              <div class="border-graphite bg-honey rounded-2xl border p-4">
                <p class="font-mono text-[11px] tracking-[0.2em] uppercase">
                  today
                </p>
                <p class="mt-2 text-3xl font-black">
                  {formatCurrency(currentTotal)}
                </p>
                <p class="mt-1 text-xs font-bold">{selectedTier.label}</p>
              </div>
              <label class="flex items-center gap-3 text-sm font-bold sm:justify-end">
                <input
                  type="checkbox"
                  checked={state.simulateFailure}
                  onChange$={(_, target) =>
                    (state.simulateFailure = target.checked)
                  }
                  class="accent-graphite h-5 w-5"
                />
                fail next sync
              </label>
              <button
                type="submit"
                class="border-graphite bg-graphite text-paper rounded-2xl border px-5 py-4 text-sm font-black tracking-[0.16em] uppercase transition hover:-translate-y-0.5 sm:col-span-2"
              >
                Reserve now
              </button>
            </div>

            {state.error && (
              <p class="border-clay bg-clay/10 text-clay rounded-2xl border px-4 py-3 text-sm font-bold">
                {state.error}
              </p>
            )}
          </form>
        </section>

        <aside class="order-3 grid content-start gap-5 self-start lg:col-span-2 xl:col-span-1">
          <section class="border-graphite rounded-[2.3rem] border bg-white p-5 shadow-[10px_10px_0_rgba(31,35,29,0.13)]">
            <div class="flex items-start justify-between gap-4">
              <div>
                <p class="text-graphite/45 font-mono text-xs tracking-[0.28em] uppercase">
                  receipt stack
                </p>
                <h2 class="mt-2 text-3xl font-black tracking-[-0.06em]">
                  Local first.
                </h2>
              </div>
              <button
                type="button"
                onClick$={clearTickets$}
                class="border-graphite/20 text-graphite/55 rounded-full border px-3 py-1 text-xs font-black tracking-[0.12em] uppercase"
              >
                clear
              </button>
            </div>

            <div class="mt-5 grid grid-cols-3 gap-2">
              <div class="border-graphite/20 bg-paper rounded-2xl border p-3">
                <p class="text-graphite/45 font-mono text-[10px] tracking-[0.18em] uppercase">
                  all
                </p>
                <p class="text-2xl font-black">{state.tickets.length}</p>
              </div>
              <div class="border-graphite/20 bg-paper rounded-2xl border p-3">
                <p class="text-graphite/45 font-mono text-[10px] tracking-[0.18em] uppercase">
                  ok
                </p>
                <p class="text-2xl font-black">{confirmedCount}</p>
              </div>
              <div class="border-graphite/20 bg-paper rounded-2xl border p-3">
                <p class="text-graphite/45 font-mono text-[10px] tracking-[0.18em] uppercase">
                  retry
                </p>
                <p class="text-2xl font-black">{failedCount}</p>
              </div>
            </div>

            <div class="mt-5 space-y-3">
              {state.tickets.length === 0 ? (
                <p class="border-graphite/25 bg-paper text-graphite/60 rounded-[1.5rem] border border-dashed p-5 text-sm leading-6">
                  Create a reservation and the receipt appears here before the
                  mock backend confirms it.
                </p>
              ) : (
                state.tickets.map((ticket) => (
                  <article
                    key={ticket.id}
                    class="receipt-card border-graphite bg-paper rounded-[1.5rem] border p-4"
                  >
                    <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p class="text-graphite/45 font-mono text-xs tracking-[0.2em] uppercase">
                          #{ticket.position}
                        </p>
                        <h3 class="mt-1 text-lg font-black">
                          {getTier(ticket.tier).label}
                        </h3>
                      </div>
                      <span
                        class={`rounded-full border px-3 py-1 text-xs font-black ${getStatusClass(ticket.status)}`}
                      >
                        {getStatusLabel(ticket.status)}
                      </span>
                    </div>
                    <p class="text-graphite/65 mt-3 text-sm break-all">
                      {ticket.email}
                    </p>
                    <div class="text-graphite/45 mt-4 flex flex-col gap-1 font-mono text-xs tracking-[0.14em] uppercase sm:flex-row sm:items-center sm:justify-between">
                      <span>{ticket.quantity} units</span>
                      <span>{formatCurrency(ticket.total)}</span>
                    </div>
                    {ticket.status === "failed" && (
                      <button
                        type="button"
                        onClick$={() => retryTicket$(ticket.id)}
                        class="border-clay bg-clay text-paper mt-4 w-full rounded-2xl border px-4 py-3 text-sm font-black tracking-[0.14em] uppercase"
                      >
                        Retry receipt
                      </button>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>

          <section class="border-graphite bg-cream rounded-[2.3rem] border p-5">
            <p class="text-graphite/45 font-mono text-xs tracking-[0.28em] uppercase">
              pulse log
            </p>
            <div class="mt-4 space-y-3">
              {state.logs.map((log) => (
                <article
                  key={log.id}
                  class="border-graphite/20 border-l-4 pl-4"
                >
                  <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <h3 class="font-black tracking-[-0.03em]">{log.label}</h3>
                    <span
                      class={`rounded-full border px-2 py-0.5 text-[10px] font-black ${getStatusClass(log.status)}`}
                    >
                      {getStatusLabel(log.status)}
                    </span>
                  </div>
                  <p class="text-graphite/60 mt-1 text-sm leading-5">
                    {log.detail}
                  </p>
                  <p class="text-graphite/35 mt-2 font-mono text-[10px] tracking-[0.18em] uppercase">
                    {formatTime(log.createdAt)}
                  </p>
                </article>
              ))}
            </div>
          </section>
        </aside>
      </section>
    </main>
  );
});

export const head: DocumentHead = {
  title: "Orderpulse | Qwik Reservation Desk",
  meta: [
    {
      name: "description",
      content:
        "Minimal Qwik pre-order reservation desk with optimistic receipts, retryable local state, Tailwind CSS 4, and static deployment.",
    },
  ],
};

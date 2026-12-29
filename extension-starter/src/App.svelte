<script>
  // Kept in the project. `$view` is its value.
  const view = marasi.store("view", { query: "" }, { persist: true });

  /** @type {Marasi.PairSummary[]} */
  let pairs = $state.raw([]);
  /** @type {{ host: string, count: number }[]} */
  let hosts = $state.raw([]);
  let error = $state("");
  let loaded = $state(false);
  let reads = 0;

  async function read() {
    const mine = ++reads;
    try {
      const [page, counted] = await Promise.all([marasi.traffic.list({ query: $view.query, limit: 100 }), marasi.call("hosts")]);
      // A later read may have answered first.
      if (mine !== reads) return;
      pairs = page.items;
      // Lua's empty table isn't an array.
      hosts = Array.from(counted.hosts);
      error = "";
      loaded = true;
    } catch (err) {
      if (mine === reads) error = err instanceof Error ? err.message : String(err);
    }
  }

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  function readSoon() {
    // Not put off by each new event, so busy traffic still shows.
    timer ??= setTimeout(() => {
      timer = undefined;
      read();
    }, 250);
  }

  marasi.traffic.on("response", readSoon);
  marasi.on_resync(readSoon);
  view.ready.then(read);

  /** @param {Marasi.PairSummary} pair */
  const open = ({ id }) => marasi.ui.open({ type: "pair", id });
  /** @param {number} code */
  const statusClass = (code) => (code < 0 ? "m-status-pending" : `m-status-${Math.floor(code / 100)}xx`);
</script>

<main class="m-page">
  <header class="m-toolbar">
    <h1>My Extension</h1>
    <input class="m-input filter" aria-label="Filter" placeholder="Filter" autocapitalize="off" autocomplete="off" spellcheck="false" bind:value={$view.query} oninput={readSoon} />
    {#if error}<span class="m-error" role="alert">{error}</span>{/if}
  </header>
  <div class="m-panes">
    <section class="m-pane requests" aria-label="Requests">
      <div class="m-pane-head">Requests</div>
      <div class="m-pane-body">
        <table class="m-table">
          <thead>
            <tr><th class="m-num">#</th><th>Method</th><th class="m-num">Status</th><th>Host</th><th class="m-fill">Path</th></tr>
          </thead>
          <tbody>
            {#each pairs as pair (pair.id)}
              <tr class={pair.highlight ? `m-highlight-${pair.highlight}` : undefined}>
                <td class="m-num m-quiet">{pair.number}</td>
                <td class="m-method-{pair.method}">{pair.method}</td>
                <td class="m-num {statusClass(pair.status_code)}">{pair.status_code < 0 ? "…" : pair.status_code}</td>
                <td class="host">{pair.host}</td>
                <td class="m-fill open"><button title="Open in the Ledger" onclick={() => open(pair)}>{pair.path}</button></td>
              </tr>
            {/each}
          </tbody>
        </table>
        {#if loaded && !pairs.length}<p class="m-pad m-quiet">No requests</p>{/if}
      </div>
    </section>
    <section class="m-pane" aria-label="Hosts">
      <div class="m-pane-head">Hosts</div>
      <div class="m-pane-body">
        <table class="m-table">
          <tbody>
            {#each hosts as { host, count } (host)}
              <tr><td class="m-fill">{host}</td><td class="m-num">{count}</td></tr>
            {/each}
          </tbody>
        </table>
        {#if loaded && !hosts.length}<p class="m-pad m-quiet">No hosts</p>{/if}
      </div>
    </section>
  </div>
</main>

<style>
  .filter {
    max-width: 20rem;
  }
  .requests {
    flex-grow: 3;
  }
  .host {
    max-width: 14rem;
  }
  /* The button fills its cell, so all of it can be pressed. */
  .open {
    padding: 0;
  }
  .open button {
    display: block;
    width: 100%;
    padding: 0 6px;
    overflow: hidden;
    background: none;
    line-height: 1.3125rem;
    text-align: left;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  .open button:hover {
    text-decoration: underline;
  }
  @media (pointer: coarse) {
    .open button {
      line-height: 2rem;
    }
  }
  /* A phone: one pane over the other. */
  @media (max-width: 40rem) {
    .host {
      max-width: 7rem;
    }
    .m-panes {
      flex-direction: column;
    }
    .m-pane + .m-pane {
      border-top: 1px solid var(--m-line);
      border-left: 0;
    }
  }
</style>

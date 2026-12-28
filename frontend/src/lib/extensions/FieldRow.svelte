<script>
	// One field of the settings: its label, beside it or over it by the room
	// there is, and a note under it.
	/** The field the label is for; none for a switch, which names itself. */
	export let id = undefined;
	export let label;
</script>

<div class="field-row">
	<div class="field-grid">
		{#if id}<label class="min-w-0 break-words" for={id}>{label}</label>{:else}<span class="min-w-0 break-words">{label}</span>{/if}
		<div class="flex min-w-0 items-center gap-2"><slot /></div>
		<div class="field-note min-w-0 break-words text-2xs empty:hidden"><slot name="note" /></div>
	</div>
</div>

<style>
	.field-row {
		container-type: inline-size;
	}
	.field-grid {
		display: grid;
		align-items: center;
		gap: 0.25rem 1rem;
		grid-template-columns: minmax(0, 1fr);
	}
	@container (min-width: 22rem) {
		.field-grid {
			grid-template-columns: minmax(6rem, 2fr) minmax(0, 3fr);
		}
		.field-note {
			grid-column: 2;
		}
	}
</style>

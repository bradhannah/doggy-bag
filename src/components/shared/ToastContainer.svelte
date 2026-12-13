<script lang="ts">
  import { toasts } from '../../stores/toast';
  import Toast from './Toast.svelte';
</script>

<!-- Bottom centre, clear of the buttons that end each list row. -->
{#if $toasts.length > 0}
  <div class="toast-container" aria-live="polite" aria-atomic="true">
    {#each $toasts as toast (toast.id)}
      <Toast {toast} />
    {/each}
  </div>
{/if}

<style>
  .toast-container {
    position: fixed;
    bottom: var(--space-6);
    left: 0;
    right: 0;
    z-index: var(--z-toast);
    display: flex;
    flex-direction: column-reverse;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-4);
    pointer-events: none;
  }
</style>

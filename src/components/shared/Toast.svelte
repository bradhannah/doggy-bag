<script lang="ts">
  import type { Toast, ToastType } from '../../stores/toast';
  import { removeToast } from '../../stores/toast';

  export let toast: Toast;

  function getIcon(type: ToastType): string {
    switch (type) {
      case 'success':
        return '✓';
      case 'error':
        return '✕';
      case 'warning':
        return '⚠';
      case 'info':
        return 'ℹ';
    }
  }

  function handleAction() {
    toast.action?.run();
    removeToast(toast.id);
  }
</script>

<!-- Clicks pass through a toast to the page under it; only its action takes them. -->
<div class="toast toast-{toast.type}" role="alert">
  <span class="toast-icon" aria-hidden="true">{getIcon(toast.type)}</span>
  <span class="toast-message">{toast.message}</span>
  {#if toast.action}
    <button type="button" class="btn btn-sm btn-link toast-action" on:click={handleAction}>
      {toast.action.label}
    </button>
  {/if}
</div>

<style>
  .toast {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--control-height);
    max-width: calc(var(--panel-width-medium) * 0.75);
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-md);
    background: var(--bg-elevated);
    border: 1px solid var(--border-default);
    box-shadow: var(--shadow-md);
    box-sizing: border-box;
    pointer-events: none;
    animation: rise 0.2s ease-out;
  }

  @keyframes rise {
    from {
      transform: translateY(var(--space-2));
      opacity: 0;
    }
    to {
      transform: translateY(0);
      opacity: 1;
    }
  }

  .toast-icon {
    flex-shrink: 0;
    font-size: var(--font-size-md);
    text-align: center;
  }

  .toast-message {
    flex: 1;
    font-size: var(--font-size-sm);
    line-height: 1.4;
    color: var(--text-primary);
  }

  .toast-action {
    flex-shrink: 0;
    margin-right: calc(var(--space-2) * -1);
    padding: 0 var(--space-2);
    font-weight: 600;
    pointer-events: auto;
  }

  /* Type-specific styles */
  .toast-success {
    border-color: var(--success-border);
  }

  .toast-success .toast-icon {
    color: var(--success);
  }

  .toast-error {
    border-color: var(--error-border);
  }

  .toast-error .toast-icon {
    color: var(--error);
  }

  .toast-warning {
    border-color: var(--warning-border);
  }

  .toast-warning .toast-icon {
    color: var(--warning);
  }

  .toast-info {
    border-color: var(--border-focus);
  }

  .toast-info .toast-icon {
    color: var(--accent);
  }
</style>

<script setup lang="ts">
import WtButton from "../../src/design/ui/WtButton.vue";
import { confirmDeletePlan, useReferenceStore } from "./store.ts";

const store = useReferenceStore();
</script>

<template>
  <button
    type="button"
    class="wt-modal-scrim"
    aria-label="Close"
    @click="store.modal = 'none'"
  />
  <div class="wt-confirm" role="dialog" aria-label="Delete plan">
    <h2>Delete “My Plan”?</h2>
    <p>Removes 4 tracks, 12 cycles, and 18 goals in this plan.</p>
    <div class="wt-confirm-actions">
      <WtButton
        kind="ghost"
        :disabled="false"
        label="Cancel"
        @click="store.modal = 'none'"
      >
        Cancel
      </WtButton>
      <WtButton
        kind="danger"
        :disabled="false"
        label="Delete plan"
        @click="confirmDeletePlan(store)"
      >
        Delete plan
      </WtButton>
    </div>
  </div>
</template>

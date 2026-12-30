<template><main class="nova-app"><CombatGame /></main></template>
<script setup lang="ts">
// Keep the original SFC URL stable for already-open development windows.
// This component contains the unified original-map game, with no scene switcher.
import CombatGame from './components/TrainingGame.vue'
</script>
<style>
.nova-app { width: 100%; height: 100%; }
</style>

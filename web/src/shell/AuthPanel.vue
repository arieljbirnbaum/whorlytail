<script setup lang="ts">
import { onMounted, ref } from "vue";

export type AuthSignUp = {
  readonly invite: string;
  readonly username: string;
  readonly password: string;
  readonly timeZone: string;
};

const emit = defineEmits<{
  logIn: [username: string, password: string];
  signUp: [input: AuthSignUp];
}>();

const loginForm = ref<HTMLFormElement | null>(null);
const signupForm = ref<HTMLFormElement | null>(null);
const signupZone = ref("");
const timeZones = ref<readonly string[]>([]);

onMounted(() => {
  try {
    timeZones.value = Intl.supportedValuesOf("timeZone");
  } catch {
    timeZones.value = [];
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (typeof zone === "string" && zone.length > 0) signupZone.value = zone;
});

function fieldValue(form: HTMLFormElement, name: string): string {
  const element = form.elements.namedItem(name);
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  )
    return element.value;
  return "";
}

function onLogin(event: Event): void {
  event.preventDefault();
  const form = loginForm.value;
  if (form === null) return;
  emit("logIn", fieldValue(form, "username"), fieldValue(form, "password"));
}

function onSignUp(event: Event): void {
  event.preventDefault();
  const form = signupForm.value;
  if (form === null) return;
  emit("signUp", {
    invite: fieldValue(form, "invite"),
    username: fieldValue(form, "username"),
    password: fieldValue(form, "password"),
    timeZone: fieldValue(form, "timeZone"),
  });
}

function clear(): void {
  loginForm.value?.reset();
  signupForm.value?.reset();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (typeof zone === "string" && zone.length > 0) signupZone.value = zone;
}

defineExpose({ clear });
</script>

<template>
  <section class="panel">
    <h2 id="login-title">Log in</h2>
    <form
      id="login-form"
      ref="loginForm"
      aria-labelledby="login-title"
      @submit="onLogin"
    >
      <label
        >Username
        <input name="username" autocomplete="username" required
      /></label>
      <label
        >Password
        <input
          name="password"
          type="password"
          autocomplete="current-password"
          required
      /></label>
      <button type="submit">Log in</button>
    </form>
  </section>
  <section class="panel">
    <h2 id="signup-title">Sign up</h2>
    <form
      id="signup-form"
      ref="signupForm"
      aria-labelledby="signup-title"
      @submit="onSignUp"
    >
      <label
        >Invite code <input name="invite" autocomplete="off" required
      /></label>
      <label
        >Username
        <input name="username" autocomplete="username" required
      /></label>
      <label
        >Password
        <input
          name="password"
          type="password"
          autocomplete="new-password"
          required
      /></label>
      <label
        >Time zone
        <input
          id="signup-zone"
          v-model="signupZone"
          name="timeZone"
          list="time-zones"
          autocomplete="off"
          required
      /></label>
      <datalist id="time-zones">
        <option v-for="name in timeZones" :key="name" :value="name" />
      </datalist>
      <button type="submit">Sign up</button>
    </form>
  </section>
</template>

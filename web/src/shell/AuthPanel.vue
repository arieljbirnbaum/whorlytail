<script setup lang="ts">
import { onMounted, ref } from "vue";
import type { SignUpInput } from "../ui/contract.ts";

const props = defineProps<{
  resetToken: string | null;
}>();

const emit = defineEmits<{
  logIn: [username: string, password: string];
  signUp: [input: SignUpInput];
  requestPasswordReset: [username: string];
  completePasswordReset: [token: string, newPassword: string];
}>();

const loginForm = ref<HTMLFormElement | null>(null);
const signupForm = ref<HTMLFormElement | null>(null);
const resetRequestForm = ref<HTMLFormElement | null>(null);
const resetCompleteForm = ref<HTMLFormElement | null>(null);
const signupZone = ref("");
const timeZones = ref<readonly string[]>([]);
const showResetRequest = ref(false);
const authTab = ref<"logIn" | "signUp">("logIn");
const loginPasswordVisible = ref(false);
const signupPasswordVisible = ref(false);
const resetPasswordVisible = ref(false);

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

function onRequestReset(event: Event): void {
  event.preventDefault();
  const form = resetRequestForm.value;
  if (form === null) return;
  emit("requestPasswordReset", fieldValue(form, "username"));
}

function onCompleteReset(event: Event): void {
  event.preventDefault();
  const form = resetCompleteForm.value;
  if (form === null || props.resetToken === null) return;
  emit(
    "completePasswordReset",
    props.resetToken,
    fieldValue(form, "newPassword"),
  );
}

function passwordInputType(visible: boolean): "text" | "password" {
  return visible ? "text" : "password";
}

function passwordToggleLabel(visible: boolean): string {
  return visible ? "Hide" : "Show";
}
</script>

<template>
  <div
    class="auth-stack"
    :data-auth-mode="resetToken !== null ? 'reset' : authTab"
  >
    <section v-if="resetToken !== null" class="auth-card">
      <h2 id="reset-complete-title">Choose a new password</h2>
      <form
        id="reset-complete-form"
        ref="resetCompleteForm"
        aria-labelledby="reset-complete-title"
        @submit="onCompleteReset"
      >
        <label class="password-field"
          >New password
          <span class="password-input-row">
            <input
              name="newPassword"
              :type="passwordInputType(resetPasswordVisible)"
              autocomplete="new-password"
              required
            />
            <button
              type="button"
              class="ghost password-toggle"
              :aria-pressed="resetPasswordVisible ? 'true' : 'false'"
              @click="resetPasswordVisible = !resetPasswordVisible"
            >
              {{ passwordToggleLabel(resetPasswordVisible) }}
            </button>
          </span>
        </label>
        <button type="submit" class="primary-act">Save new password</button>
      </form>
    </section>

    <template v-else>
      <div class="auth-tabs" role="tablist" aria-label="Account access">
        <button
          type="button"
          role="tab"
          id="auth-tab-login"
          class="auth-tab"
          :aria-selected="authTab === 'logIn' ? 'true' : 'false'"
          :tabindex="authTab === 'logIn' ? 0 : -1"
          @click="authTab = 'logIn'"
        >
          Log in
        </button>
        <button
          type="button"
          role="tab"
          id="auth-tab-signup"
          class="auth-tab"
          :aria-selected="authTab === 'signUp' ? 'true' : 'false'"
          :tabindex="authTab === 'signUp' ? 0 : -1"
          @click="authTab = 'signUp'"
        >
          Sign up
        </button>
      </div>

      <section
        v-show="authTab === 'logIn'"
        class="auth-card"
        role="tabpanel"
        aria-labelledby="auth-tab-login"
      >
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
          <label class="password-field"
            >Password
            <span class="password-input-row">
              <input
                name="password"
                :type="passwordInputType(loginPasswordVisible)"
                autocomplete="current-password"
                required
              />
              <button
                type="button"
                class="ghost password-toggle"
                :aria-pressed="loginPasswordVisible ? 'true' : 'false'"
                @click="loginPasswordVisible = !loginPasswordVisible"
              >
                {{ passwordToggleLabel(loginPasswordVisible) }}
              </button>
            </span>
          </label>
          <button type="submit" class="primary-act">Log in</button>
        </form>
        <button
          type="button"
          class="ghost auth-secondary"
          id="show-reset-request"
          :aria-expanded="showResetRequest ? 'true' : 'false'"
          @click="showResetRequest = !showResetRequest"
        >
          Forgot password
        </button>
        <div
          v-if="showResetRequest"
          class="auth-reset-request"
          id="reset-request-panel"
        >
          <h2 id="reset-request-title">Reset password</h2>
          <p class="auth-copy">
            If this username has a verified email, Whorlytail sends a reset link.
          </p>
          <form
            id="reset-request-form"
            ref="resetRequestForm"
            aria-labelledby="reset-request-title"
            @submit="onRequestReset"
          >
            <label
              >Username
              <input name="username" autocomplete="username" required
            /></label>
            <button type="submit" class="primary-act">Send reset link</button>
          </form>
        </div>
      </section>

      <section
        v-show="authTab === 'signUp'"
        class="auth-card"
        role="tabpanel"
        aria-labelledby="auth-tab-signup"
      >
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
          <label class="password-field"
            >Password
            <span class="password-input-row">
              <input
                name="password"
                :type="passwordInputType(signupPasswordVisible)"
                autocomplete="new-password"
                minlength="8"
                required
                aria-describedby="signup-password-hint"
              />
              <button
                type="button"
                class="ghost password-toggle"
                :aria-pressed="signupPasswordVisible ? 'true' : 'false'"
                @click="signupPasswordVisible = !signupPasswordVisible"
              >
                {{ passwordToggleLabel(signupPasswordVisible) }}
              </button>
            </span>
          </label>
          <p id="signup-password-hint" class="auth-copy">
            At least 8 characters.
          </p>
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
          <button type="submit" class="primary-act">Sign up</button>
        </form>
      </section>
    </template>
  </div>
</template>

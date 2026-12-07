<template>
  <ElDialog
    v-model="visible"
    title="官网咨询 · 邮件配置"
    width="600px"
    top="5vh"
    class="inquiry-mail-dialog"
    :close-on-click-modal="false"
    :before-close="close"
    @closed="form.password = ''"
  >
    <ElAlert
      title="保存后立即生效。授权码加密保存且不会回显，留空表示保留原授权码。"
      type="info"
      :closable="false"
      show-icon
    />
    <ElForm
      v-loading="loading"
      label-position="top"
      :disabled="busy || loading || !loaded"
      class="mail-form"
      @submit.prevent
    >
      <ElFormItem label="启用邮件通知"
        ><ElSwitch v-model="form.enabled" aria-label="启用邮件通知"
      /></ElFormItem>
      <ElFormItem label="SMTP 服务器"
        ><ElInput
          v-model="form.host"
          aria-label="SMTP 服务器"
          maxlength="253"
          placeholder="填写邮箱服务商提供的 SMTP 主机名"
      /></ElFormItem>
      <div class="mail-row">
        <ElFormItem label="端口"
          ><ElInputNumber
            v-model="form.port"
            aria-label="SMTP 端口"
            :min="1"
            :max="65535"
            :precision="0"
        /></ElFormItem>
        <ElFormItem label="加密方式"
          ><ElSelect v-model="form.security" aria-label="加密方式"
            ><ElOption label="SSL / TLS" value="ssl" /><ElOption
              label="STARTTLS"
              value="starttls" /></ElSelect
        ></ElFormItem>
      </div>
      <ElFormItem label="发件邮箱"
        ><ElInput v-model="form.username" aria-label="发件邮箱" autocomplete="off" maxlength="254"
      /></ElFormItem>
      <ElFormItem label="SMTP 授权码">
        <ElInput
          v-model="form.password"
          aria-label="SMTP 授权码"
          type="password"
          autocomplete="new-password"
          maxlength="500"
          :placeholder="passwordConfigured ? '已配置，留空保持不变' : '填写邮箱的 SMTP 授权码'"
          :disabled="form.clear_password"
        />
        <p class="mail-hint">请在邮箱设置中开启 SMTP，使用授权码，而非邮箱登录密码。</p>
        <ElCheckbox
          v-if="passwordConfigured"
          v-model="form.clear_password"
          @change="form.password = ''"
          >清除已保存的授权码（需先关闭邮件通知）</ElCheckbox
        >
      </ElFormItem>
      <ElFormItem label="收件邮箱"
        ><ElInput v-model="form.recipient" aria-label="收件邮箱" maxlength="254"
      /></ElFormItem>
    </ElForm>
    <p v-if="error" role="alert" class="mail-error">{{ error }}</p>
    <p v-if="connectionResult" role="status" class="mail-hint">{{ connectionResult }}</p>
    <p class="mail-hint">
      测试连接使用已保存的配置，只验证服务器连接和账号认证，不发送邮件。保存后，可在咨询详情中重试历史通知。
    </p>
    <template #footer>
      <ElButton :disabled="busy" @click="visible = false">关闭</ElButton>
      <ElButton :disabled="busy || loading || dirty || !configured" @click="testConnection"
        >测试连接</ElButton
      >
      <ElButton type="primary" :loading="busy" :disabled="loading || !loaded" @click="save"
        >保存配置</ElButton
      >
    </template>
  </ElDialog>
</template>
<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import {
  InquiryAPI,
  type InquiryMailConfig,
  type InquiryMailInput,
} from "@/api/module_system/inquiry";
const emit = defineEmits<{ saved: [] }>();
const visible = ref(false),
  busy = ref(false),
  loading = ref(false),
  loaded = ref(false),
  passwordConfigured = ref(false),
  configured = ref(false);
const error = ref(""),
  connectionResult = ref(""),
  baseline = ref("");
const form = reactive<InquiryMailInput>({
  enabled: false,
  host: "",
  port: 465,
  security: "ssl",
  username: "",
  password: "",
  recipient: "",
  clear_password: false,
});
const dirty = computed(() => JSON.stringify(form) !== baseline.value);
function accept(data: InquiryMailConfig) {
  Object.assign(form, {
    enabled: data.enabled,
    host: data.host,
    port: data.port,
    security: data.security,
    username: data.username,
    recipient: data.recipient,
    password: "",
    clear_password: false,
  });
  passwordConfigured.value = data.password_configured;
  configured.value = data.configured;
  baseline.value = JSON.stringify(form);
}
async function open() {
  visible.value = true;
  loading.value = true;
  loaded.value = false;
  error.value = "";
  connectionResult.value = "";
  form.password = "";
  try {
    const response = await InquiryAPI.mailConfig();
    if (response.data.data) {
      accept(response.data.data);
      loaded.value = true;
    }
  } catch {
    error.value = "无法读取邮件配置，请关闭后重试。";
  } finally {
    loading.value = false;
  }
}
function close(done: () => void) {
  if (!busy.value) {
    form.password = "";
    done();
  }
}
async function save() {
  if (busy.value || loading.value || !loaded.value) return;
  error.value = "";
  connectionResult.value = "";
  if (
    form.enabled &&
    (!form.host.trim() ||
      !form.username.trim() ||
      !form.recipient.trim() ||
      (!form.password && !passwordConfigured.value) ||
      form.clear_password)
  ) {
    error.value = "启用通知前请完整填写服务器、发件邮箱、收件邮箱与授权码。";
    return;
  }
  busy.value = true;
  try {
    const response = await InquiryAPI.saveMailConfig({ ...form });
    if (response.data.data) accept(response.data.data);
    emit("saved");
  } catch {
    error.value = "配置未保存，请检查填写内容后重试。";
  } finally {
    busy.value = false;
  }
}
async function testConnection() {
  if (busy.value || dirty.value || !configured.value) return;
  busy.value = true;
  connectionResult.value = "";
  error.value = "";
  try {
    await InquiryAPI.testMailConnection();
    connectionResult.value = "SMTP 连接与认证成功，未发送邮件。";
  } catch {
    error.value = "连接或认证失败，请检查服务器、端口、加密方式和授权码。";
  } finally {
    busy.value = false;
  }
}
defineExpose({ open });
</script>
<style scoped>
:global(.inquiry-mail-dialog) {
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 32px);
  max-height: 90dvh;
}
:global(.inquiry-mail-dialog .el-dialog__body) {
  overflow-y: auto;
  min-height: 0;
}
:global(.inquiry-mail-dialog .el-dialog__header),
:global(.inquiry-mail-dialog .el-dialog__footer) {
  flex-shrink: 0;
}
.mail-form {
  margin-top: 20px;
}
.mail-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}
.mail-row .el-input-number {
  width: 100%;
}
.mail-hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
  margin-top: 8px;
}
.mail-error {
  color: var(--el-color-danger);
}
@media (max-width: 500px) {
  .mail-row {
    grid-template-columns: 1fr;
    gap: 0;
  }
}
</style>

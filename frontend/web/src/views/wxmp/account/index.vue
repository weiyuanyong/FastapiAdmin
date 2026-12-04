<!-- 公众号配置：凭证状态 + 连接预检 -->
<template>
  <div class="fa-full-height wxmp-account">
    <ElCard class="fa-card">
      <template #header>
        <div class="flex items-center justify-between">
          <span>微信公众号连接</span>
          <ElButton type="primary" :loading="checking" @click="runPrecheck">连接预检</ElButton>
        </div>
      </template>

      <ElAlert
        type="info"
        :closable="false"
        show-icon
        title="个人未认证订阅号能力边界"
        description="素材上传接口可用；草稿箱接口可能返回 48001（未授权），届时降级为手动复制发布；发布接口已被官方回收，本系统不接入。AppID/AppSecret 请在 backend/env/.env 的 WECHAT_APP_ID / WECHAT_APP_SECRET 配置。"
        class="mb-4"
      />

      <div v-if="!result" class="py-10 text-center text-sm text-g-500">
        点击「连接预检」检测凭证配置与草稿箱权限
      </div>

      <div v-else class="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div class="check-item">
          <div class="check-label">AppID 配置</div>
          <FaStatusTag :type="result.app_id_configured ? 'success' : 'danger'" :label="result.app_id_configured ? '已配置' : '未配置'" />
        </div>
        <div class="check-item">
          <div class="check-label">AppSecret 配置</div>
          <FaStatusTag :type="result.secret_configured ? 'success' : 'danger'" :label="result.secret_configured ? '已配置' : '未配置'" />
        </div>
        <div class="check-item">
          <div class="check-label">access_token</div>
          <FaStatusTag :type="result.token_ok ? 'success' : 'danger'" :label="result.token_ok ? '获取成功' : '获取失败'" />
        </div>
        <div class="check-item">
          <div class="check-label">草稿箱权限</div>
          <FaStatusTag :type="result.draft_available ? 'success' : 'warning'" :label="result.draft_available ? '可用' : '不可用'" />
        </div>
      </div>

      <div v-if="result" class="mt-4">
        <div class="text-sm text-g-600">
          <span class="font-medium">预检结果：</span>{{ result.message }}
        </div>
      </div>
    </ElCard>
  </div>
</template>

<script setup lang="ts">
import WechatAPI, { type WechatPrecheckResult } from "@/api/wxmp/wechat";

defineOptions({
  name: "WxmpAccount",
  inheritAttrs: false,
});

const checking = ref(false);
const result = ref<WechatPrecheckResult | null>(null);

async function runPrecheck() {
  checking.value = true;
  try {
    const res = await WechatAPI.precheck();
    result.value = (res.data?.data ?? null) as WechatPrecheckResult | null;
  } finally {
    checking.value = false;
  }
}
</script>

<style lang="scss" scoped>
.wxmp-account {
  padding: 16px;
}

.check-item {
  padding: 12px;
  background: var(--el-fill-color-lighter);
  border-radius: var(--fa-radius-sm, 8px);
}

.check-label {
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>

<template>
  <div class="inquiry-page">
    <ElAlert
      v-if="!mailConfigured"
      title="邮件通知未启用或尚未配置，咨询仍会保存。请通过“邮件配置”完成设置，再重试通知。"
      type="warning"
      :closable="false"
      show-icon
    />
    <ElCard>
      <template #header
        ><div class="inquiry-toolbar">
          <h2>官网咨询</h2>
          <div class="inquiry-filters">
            <ElButton v-hasPerm="['module_system:inquiry:config']" @click="mailDialog?.open()"
              >邮件配置</ElButton
            >
            <ElSelect
              v-model="filter"
              aria-label="跟进状态"
              placeholder="全部状态"
              clearable
              @change="
                page = 1;
                load();
              "
              ><ElOption
                v-for="(label, value) in statuses"
                :key="value"
                :value="value"
                :label="label" /></ElSelect
            ><ElButton :loading="loading" @click="load">刷新</ElButton>
          </div>
        </div></template
      >
      <ElTable v-loading="loading" :data="rows" empty-text="暂无官网咨询">
        <ElTableColumn prop="created_time" label="提交时间" width="175" />
        <ElTableColumn prop="contact" label="联系方式" min-width="180" show-overflow-tooltip />
        <ElTableColumn prop="message" label="需求" min-width="230" show-overflow-tooltip />
        <ElTableColumn label="跟进状态" width="110"
          ><template #default="{ row }"
            ><ElTag>{{ statuses[row.status as Inquiry["status"]] }}</ElTag></template
          ></ElTableColumn
        >
        <ElTableColumn label="邮件通知" width="130"
          ><template #default="{ row }"
            ><ElTag :type="row.notification_status === 'sent' ? 'success' : 'warning'">{{
              mailStates[row.notification_status] || row.notification_status
            }}</ElTag></template
          ></ElTableColumn
        >
        <ElTableColumn label="操作" width="120"
          ><template #default="{ row }"
            ><ElButton link type="primary" @click="open(row as Inquiry)"
              >查看 / 跟进</ElButton
            ></template
          ></ElTableColumn
        >
      </ElTable>
      <ElPagination
        v-model:current-page="page"
        :page-size="20"
        :total="total"
        layout="total, prev, pager, next"
        @current-change="load"
      />
    </ElCard>
    <MailConfigDialog ref="mailDialog" @saved="load" />
    <ElDialog v-model="visible" title="咨询详情与跟进" width="680px" :close-on-click-modal="false">
      <template v-if="selected">
        <ElDescriptions :column="1" border>
          <ElDescriptionsItem label="联系方式">{{ selected.contact }}</ElDescriptionsItem>
          <ElDescriptionsItem label="来源页面">{{ selected.source_path }}</ElDescriptionsItem>
          <ElDescriptionsItem label="提交时间">{{ selected.created_time }}</ElDescriptionsItem>
          <ElDescriptionsItem label="需求"
            ><div class="inquiry-message">{{ selected.message }}</div></ElDescriptionsItem
          >
          <ElDescriptionsItem label="邮件"
            >{{ mailStates[selected.notification_status] }} · 尝试
            {{ selected.notification_attempts }} 次
            <div>{{ selected.notification_error }}</div></ElDescriptionsItem
          >
        </ElDescriptions>
        <ElForm label-position="top" class="inquiry-form">
          <ElFormItem label="跟进状态"
            ><ElSelect v-model="editStatus" aria-label="编辑跟进状态"
              ><ElOption
                v-for="(label, value) in statuses"
                :key="value"
                :label="label"
                :value="value" /></ElSelect
          ></ElFormItem>
          <ElFormItem label="跟进备注"
            ><ElInput
              v-model="note"
              aria-label="跟进备注"
              type="textarea"
              :rows="4"
              :maxlength="2000"
              show-word-limit
          /></ElFormItem>
        </ElForm>
      </template>
      <template #footer
        ><ElButton @click="visible = false">关闭</ElButton
        ><ElButton
          v-hasPerm="['module_system:inquiry:notify']"
          :disabled="!mailConfigured || selected?.notification_status === 'sent' || busy"
          @click="retry"
          >重试邮件通知</ElButton
        ><ElButton
          v-hasPerm="['module_system:inquiry:update']"
          type="primary"
          :loading="busy"
          @click="save"
          >保存跟进</ElButton
        ></template
      >
    </ElDialog>
  </div>
</template>
<script setup lang="ts">
import { onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { InquiryAPI, type Inquiry } from "@/api/module_system/inquiry";
import MailConfigDialog from "./components/MailConfigDialog.vue";
const mailDialog = ref<InstanceType<typeof MailConfigDialog>>();
defineOptions({ name: "WebsiteInquiry" });
const statuses = { pending: "待联系", following: "跟进中", closed: "已结束" };
const mailStates: Record<string, string> = {
  pending: "待通知",
  sending: "发送中",
  sent: "已发送",
  failed: "发送失败",
  not_configured: "未配置",
};
const rows = ref<Inquiry[]>([]);
const page = ref(1),
  total = ref(0),
  filter = ref("");
const loading = ref(false),
  busy = ref(false),
  visible = ref(false),
  mailConfigured = ref(true);
const selected = ref<Inquiry>();
const editStatus = ref<Inquiry["status"]>("pending"),
  note = ref("");
let generation = 0;
async function load() {
  const current = ++generation;
  loading.value = true;
  try {
    const response = await InquiryAPI.list({
      page_no: page.value,
      page_size: 20,
      status: filter.value || undefined,
    });
    if (current !== generation) return;
    const result = response.data.data;
    if (result) {
      rows.value = result.items;
      total.value = result.total;
      mailConfigured.value = result.mail_configured;
    }
  } catch {
    /* HTTP utility displays errors. */
  } finally {
    if (current === generation) loading.value = false;
  }
}
function open(row: Inquiry) {
  selected.value = row;
  editStatus.value = row.status;
  note.value = row.note;
  visible.value = true;
}
async function save() {
  if (!selected.value || busy.value) return;
  busy.value = true;
  try {
    await InquiryAPI.update(selected.value.id, { status: editStatus.value, note: note.value });
    visible.value = false;
    ElMessage.success("跟进已保存");
    await load();
  } catch {
    /* HTTP utility displays errors. */
  } finally {
    busy.value = false;
  }
}
async function retry() {
  if (!selected.value || busy.value) return;
  busy.value = true;
  try {
    await InquiryAPI.notify(selected.value.id);
    visible.value = false;
    ElMessage.success("已安排通知，请稍后刷新查看结果");
    await load();
  } catch {
    /* HTTP utility displays errors. */
  } finally {
    busy.value = false;
  }
}
onMounted(load);
</script>
<style scoped>
.inquiry-page {
  display: grid;
  align-content: start;
  gap: 16px;
}
.inquiry-toolbar,
.inquiry-filters {
  display: flex;
  align-items: center;
  gap: 14px;
}
.inquiry-toolbar {
  justify-content: space-between;
  flex-wrap: wrap;
}
.inquiry-toolbar h2 {
  font-size: 18px;
  margin: 0;
}
.inquiry-filters .el-select {
  width: 150px;
}
.inquiry-message {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.inquiry-form {
  margin-top: 20px;
}
.el-pagination {
  margin-top: 20px;
}
</style>

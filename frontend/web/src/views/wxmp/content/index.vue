<!-- 公众号内容创作：AI 生成 + 同步微信草稿箱 -->
<template>
  <div class="fa-full-height">
    <ElTabs v-model="activeTab" class="wxmp-tabs">
      <ElTabPane label="本地内容" name="local">
    <FaSearchBar
      v-show="showSearchBar"
      ref="searchBarRef"
      v-model="searchForm"
      :items="searchItems"
      :rules="{}"
      :is-expand="false"
      :show-expand="false"
      :show-reset="true"
      :show-search="true"
      :disabled-search="false"
      @search="handleSearch"
      @reset="onResetSearch"
    />

    <ElCard class="fa-table-card" :style="{ 'margin-top': showSearchBar ? '12px' : '0' }">
      <FaTableHeader
        v-model:columns="columnChecks"
        v-model:showSearchBar="showSearchBar"
        :loading="loading"
        @refresh="refreshData"
      >
        <template #left>
          <ElButton v-hasPerm="['module_wxmp:content:create']" type="primary" @click="openGenerate">
            AI 生成
          </ElButton>
          <ElButton v-hasPerm="['module_wxmp:content:create']" @click="handleAdd">手动新增</ElButton>
        </template>
      </FaTableHeader>

      <FaTable
        :loading="loading"
        :data="data"
        :columns="columns"
        :pagination="pagination"
        @pagination:size-change="handleSizeChange"
        @pagination:current-change="handleCurrentChange"
      />
    </ElCard>
      </ElTabPane>

      <!-- 页签 2：微信草稿箱 -->
      <ElTabPane label="微信草稿箱" name="drafts">
        <ElCard class="fa-table-card">
          <div class="mb-3 flex items-center justify-between">
            <span class="text-sm text-g-600">共 {{ draftTotal }} 篇草稿</span>
            <ElButton v-hasPerm="['module_wxmp:wechat:query']" :loading="draftLoading" @click="loadDrafts">刷新</ElButton>
          </div>
          <ElTable v-loading="draftLoading" :data="draftItems" size="small">
            <ElTableColumn label="标题" prop="title" min-width="240" show-overflow-tooltip />
            <ElTableColumn label="更新时间" width="180">
              <template #default="{ row }">{{ formatDateTime(row.update_time) }}</template>
            </ElTableColumn>
            <ElTableColumn label="草稿ID" prop="media_id" width="140" show-overflow-tooltip />
            <ElTableColumn label="操作" width="170" fixed="right">
              <template #default="{ row }">
                <ElButton link type="primary" size="small" @click="viewDraft(row as WechatDraftItem)">详情</ElButton>
                <ElButton link type="primary" size="small" @click="editDraft(row as WechatDraftItem)">编辑</ElButton>
                <ElButton link type="danger" size="small" @click="removeDraft(row as WechatDraftItem)">删除</ElButton>
              </template>
            </ElTableColumn>
            <template #empty>草稿箱为空</template>
          </ElTable>
          <div class="mt-3 flex justify-end">
            <ElPagination
              v-model:current-page="draftPage"
              :page-size="draftPageSize"
              :total="draftTotal"
              layout="total, prev, pager, next"
              @current-change="loadDrafts"
            />
          </div>
        </ElCard>
      </ElTabPane>
    </ElTabs>

    <!-- CRUD 对话框 -->
    <FaDialog
      v-model="dialogVisible.visible"
      :title="dialogVisible.title"
      dialog-class="crud-embed-dialog"
      modal-class="crud-embed-dialog"
      :form-mode="dialogVisible.type"
      :confirm-loading="submitLoading"
      @cancel="handleCloseDialog"
      @close="handleCloseDialog"
      @confirm="handleSubmit()"
      size="lg"
    >
      <template v-if="dialogVisible.type === 'detail'">
        <FaDescriptions :column="2" :data="detailFormData" :items="detailItems" max-height="70vh" />
      </template>
      <template v-else>
        <FaForm
          scrollbar
          max-height="70vh"
          :key="formRenderKey"
          ref="dataFormRef"
          v-model="formData"
          :items="formItems"
          :rules="rules"
          label-suffix=":"
          :label-width="96"
          label-position="right"
          :span="24"
          :gutter="16"
          :show-reset="false"
          :show-submit="false"
          class="crud-dialog-art-form"
        />
      </template>
    </FaDialog>

    <!-- AI 生成对话框 -->
    <FaDialog
      v-model="generateVisible"
      title="AI 生成内容"
      :confirm-loading="generating"
      @confirm="handleGenerate"
      size="lg"
    >
      <ElForm ref="generateFormRef" :model="generateForm" label-width="96px" label-position="right">
        <ElFormItem label="主题" prop="topic" :rules="[{ required: true, message: '请输入主题/选题', trigger: 'blur' }]">
          <ElInput v-model="generateForm.topic" placeholder="例如：如何提升公众号打开率" maxlength="200" />
        </ElFormItem>
        <ElFormItem label="内容类型" prop="type">
          <ElSelect v-model="generateForm.type" style="width: 100%">
            <ElOption v-for="o in CONTENT_TYPE_OPTIONS" :key="o.value" :label="o.label" :value="o.value" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="标题方向" prop="title_hint">
          <ElInput v-model="generateForm.title_hint" placeholder="可选，如：数字清单体、悬念体" maxlength="200" />
        </ElFormItem>
        <ElFormItem label="引用素材" prop="material_ids">
          <ElSelect
            v-model="generateForm.material_ids"
            multiple
            filterable
            clearable
            collapse-tags
            style="width: 100%"
            placeholder="选择要作为创作原料的素材（可多选，可留空）"
          >
            <ElOption v-for="m in materialOptions" :key="m.value" :label="m.label" :value="m.value" />
          </ElSelect>
        </ElFormItem>
      </ElForm>
    </FaDialog>

    <!-- 草稿详情 -->
    <FaDialog v-model="draftDetailVisible" title="草稿详情" size="lg">
      <div v-loading="draftDetailLoading" class="min-h-[120px]">
        <div class="mb-2 text-base font-medium">{{ draftDetail.title }}</div>
        <div v-if="draftDetail.author" class="mb-1 text-xs text-g-500">作者：{{ draftDetail.author }}</div>
        <div v-if="draftDetail.digest" class="mb-2 text-sm text-g-600">{{ draftDetail.digest }}</div>
        <img v-if="draftDetail.thumb_url" :src="draftDetail.thumb_url" class="mb-2 max-h-[140px] rounded" alt="封面" />
        <div class="draft-content" v-html="draftDetail.content"></div>
      </div>
    </FaDialog>

    <!-- 编辑草稿 -->
    <FaDialog v-model="editDraftVisible" title="编辑草稿" size="lg" :confirm-loading="editDraftLoading" @confirm="submitEditDraft">
      <ElForm :model="editForm" label-width="80px" label-position="right">
        <ElFormItem label="标题">
          <ElInput v-model="editForm.title" maxlength="64" placeholder="标题" />
        </ElFormItem>
        <ElFormItem label="作者">
          <ElInput v-model="editForm.author" maxlength="32" placeholder="作者（可选）" />
        </ElFormItem>
        <ElFormItem label="摘要">
          <ElInput v-model="editForm.digest" type="textarea" :rows="2" maxlength="120" placeholder="摘要（可选）" />
        </ElFormItem>
        <ElFormItem label="正文">
          <FaWangEditor v-model="editForm.content" :height="'320px'" placeholder="正文内容..." />
        </ElFormItem>
      </ElForm>
    </FaDialog>
  </div>
</template>

<script setup lang="ts">
import ContentAPI, { type ContentForm, type ContentGenerateForm, type ContentTable } from "@/api/wxmp/content";
import MaterialAPI, { type MaterialTable } from "@/api/wxmp/material";
import WechatAPI, { type WechatDraftDetail, type WechatDraftItem } from "@/api/wxmp/wechat";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import type FaSearchBar from "@/components/forms/fa-search-bar/index.vue";
import type { FormItem } from "@/components/forms/fa-form/index.vue";
import FaForm from "@/components/forms/fa-form/index.vue";
import { ElMessage } from "element-plus";
import { formatDateTime, renderTableOperationCell, type TableOperationAction } from "@utils";

defineOptions({
  name: "WxmpContent",
  inheritAttrs: false,
});

const CONTENT_TYPE_OPTIONS = [
  { label: "图文文章", value: 1 },
  { label: "图片消息", value: 2 },
  { label: "纯文本", value: 3 },
] as const;

const STATUS_OPTIONS = [
  { label: "草稿", value: 0 },
  { label: "已同步", value: 1 },
  { label: "同步失败", value: 2 },
] as const;

function typeLabel(type?: number): string {
  return CONTENT_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? "—";
}

function statusLabel(status?: number): string {
  return STATUS_OPTIONS.find((o) => o.value === status)?.label ?? "—";
}

const searchForm = ref<{ title?: string; type?: number; status?: number }>({
  title: undefined,
  type: undefined,
  status: undefined,
});

const showSearchBar = ref(true);
const searchBarRef = ref<InstanceType<typeof FaSearchBar> | null>(null);

const searchItems = computed<SearchFormItem[]>(() => [
  { label: "标题", key: "title", type: "input", placeholder: "请输入标题", clearable: true, span: 6 },
  { label: "内容类型", key: "type", type: "select", props: { placeholder: "请选择类型", options: CONTENT_TYPE_OPTIONS, clearable: true }, span: 6 },
  { label: "状态", key: "status", type: "select", props: { placeholder: "请选择状态", options: STATUS_OPTIONS, clearable: true }, span: 6 },
]);

const {
  columns,
  columnChecks,
  data,
  loading,
  pagination,
  getData,
  replaceSearchParams,
  resetSearchParams,
  handleSizeChange,
  handleCurrentChange,
  refreshData,
  refreshCreate,
  refreshUpdate,
  refreshRemove,
} = useTable({
  core: {
    apiFn: ContentAPI.listContent,
    apiParams: { page_no: 1, page_size: 10 },
    columnsFactory: () => [
      { type: "globalIndex", width: 56, label: "序号" },
      { prop: "title", label: "标题", minWidth: 180, showOverflowTooltip: true },
      { prop: "type", label: "类型", width: 100, formatter: (row: ContentTable) => typeLabel(row.type) },
      {
        prop: "status",
        label: "状态",
        width: 100,
        formatter: (row: ContentTable) => statusLabel(row.status),
        status: {
          0: { type: "info", text: "草稿" },
          1: { type: "success", text: "已同步" },
          2: { type: "danger", text: "同步失败" },
        },
      },
      {
        prop: "created_time",
        label: "创建时间",
        width: 170,
        formatter: (row: ContentTable) => formatDateTime(row.created_time),
      },
      {
        prop: "operation",
        label: "操作",
        width: 240,
        fixed: "right",
        align: "center",
        formatter: (row: ContentTable) => formatOperationCell(row),
      },
    ],
  },
});

function buildRowActions(row: ContentTable): TableOperationAction[] {
  return [
    { key: "detail", label: "详情", artType: "view", perm: "module_wxmp:content:query", run: () => void handleOpenDialog("detail", row.id) },
    { key: "sync", label: "同步微信", artType: "edit", perm: "module_wxmp:content:update", run: () => void syncToWechat(row) },
    { key: "edit", label: "编辑", artType: "edit", perm: "module_wxmp:content:update", run: () => void handleOpenDialog("update", row.id) },
    { key: "delete", label: "删除", artType: "delete", perm: "module_wxmp:content:delete", run: () => void deleteRow(row) },
  ];
}

function formatOperationCell(row: ContentTable) {
  return renderTableOperationCell(buildRowActions(row), {
    wrapperClass: "inline-flex flex-wrap items-center justify-end gap-1",
  });
}

async function syncToWechat(row: ContentTable) {
  try {
    await confirmDelete(`确定将「${row.title}」同步到微信草稿箱吗？`);
    await ContentAPI.syncContent(row.id!);
    ElMessage.success("已同步到微信草稿箱");
    await refreshData();
  } catch (e: any) {
    const msg = e?.response?.data?.msg || e?.message || "同步失败";
    ElMessage.error(`同步失败：${msg}`);
    await refreshData();
  }
}

async function deleteRow(row: ContentTable) {
  try {
    await confirmDelete(`确定删除内容「${row.title}」吗？`);
    await ContentAPI.deleteContent([row.id!]);
    await refreshRemove();
  } catch {
    // 用户取消
  }
}

const detailFormData = ref<ContentTable>({});
const detailItems: import("@/components/display/fa-descriptions/index.vue").DescriptionsItem[] = [
  { label: "标题", prop: "title", span: 2 },
  { label: "类型", prop: "type" },
  {
    label: "状态",
    prop: "status",
    tag: { map: { 0: { type: "info", text: "草稿" }, 1: { type: "success", text: "已同步" }, 2: { type: "danger", text: "同步失败" } } },
  },
  { label: "摘要", prop: "summary", span: 2 },
  { label: "封面图", prop: "cover_url", span: 2 },
  { label: "微信草稿ID", prop: "wechat_media_id" },
  { label: "同步失败原因", prop: "sync_error", span: 2 },
  { label: "正文", prop: "content", span: 2 },
];

const formData = ref<ContentForm>({
  id: undefined,
  title: undefined,
  type: 1,
  content: undefined,
  summary: undefined,
  cover_url: undefined,
  status: 0,
});

const { dialogVisible } = useCrudDialog();

const rules = reactive({
  title: [{ required: true, message: "请输入标题", trigger: "blur" }],
  type: [{ required: true, message: "请选择内容类型", trigger: "change" }],
});

const initialFormData: ContentForm = {
  id: undefined,
  title: undefined,
  type: 1,
  content: undefined,
  summary: undefined,
  cover_url: undefined,
  status: 0,
};

const dataFormRef = ref<InstanceType<typeof FaForm> | null>(null);
const formRenderKey = ref(0);

const { submitLoading, handleCloseDialog, handleOpenDialog, handleSubmit } = useCrudForm<ContentForm>({
  formData,
  initialFormData,
  dialogVisible,
  dataFormRef,
  formRenderKey,
  detailApi: ContentAPI.detailContent,
  createApi: ContentAPI.createContent,
  updateApi: ContentAPI.updateContent,
  titles: { create: "手动新增内容", update: "修改内容", detail: "内容详情" },
  detailFormData,
  onCreateSuccess: async () => {
    await refreshCreate();
  },
  onUpdateSuccess: async () => {
    await refreshUpdate();
  },
});

async function handleAdd() {
  await handleOpenDialog("create");
}

const formItems = computed<FormItem[]>(() => [
  { label: "标题", key: "title", type: "input", span: 24, props: { placeholder: "请输入标题", maxlength: 255 } },
  {
    label: "内容类型",
    key: "type",
    type: "select",
    span: 24,
    props: { placeholder: "请选择类型", options: CONTENT_TYPE_OPTIONS },
  },
  { label: "正文", key: "content", type: "input", span: 24, props: { type: "textarea", rows: 10, placeholder: "正文（图文用 Markdown）" } },
  { label: "摘要", key: "summary", type: "input", span: 24, props: { type: "textarea", rows: 3, maxlength: 500, placeholder: "一句话摘要" } },
  { label: "封面图", key: "cover_url", type: "input", span: 24, props: { placeholder: "封面图地址(URL)" } },
]);

// ─── AI 生成 ───
const generateVisible = ref(false);
const generating = ref(false);
const generateFormRef = ref();
const generateForm = reactive<ContentGenerateForm>({
  material_ids: [],
  topic: "",
  type: 1,
  title_hint: undefined,
});

const materialOptions = ref<{ label: string; value: number }[]>([]);

async function loadMaterialOptions() {
  try {
    const res = await MaterialAPI.listMaterial({ page_no: 1, page_size: 100 });
    const items = (res.data?.data?.items ?? []) as MaterialTable[];
    materialOptions.value = items.map((m) => ({ label: `${m.name}（${typeLabel(m.type)}）`, value: m.id! }));
  } catch {
    materialOptions.value = [];
  }
}

function openGenerate() {
  generateForm.material_ids = [];
  generateForm.topic = "";
  generateForm.type = 1;
  generateForm.title_hint = undefined;
  generateVisible.value = true;
  void loadMaterialOptions();
}

async function handleGenerate() {
  await generateFormRef.value?.validate();
  generating.value = true;
  try {
    await ContentAPI.generateContent({ ...generateForm });
    ElMessage.success("AI 生成成功，已存入草稿");
    generateVisible.value = false;
    await refreshCreate();
  } catch (e: any) {
    ElMessage.error(`生成失败：${e?.response?.data?.msg || e?.message || "未知错误"}`);
  } finally {
    generating.value = false;
  }
}

async function handleSearch(params: { title?: string; type?: number; status?: number }) {
  replaceSearchParams({ ...params });
  await getData();
}

async function onResetSearch() {
  searchForm.value = { title: undefined, type: undefined, status: undefined };
  await resetSearchParams();
}

// ─── 页签 ───
const activeTab = ref("local");

// ─── 微信草稿箱（页签） ───
const draftLoading = ref(false);
const draftItems = ref<WechatDraftItem[]>([]);
const draftTotal = ref(0);
const draftPage = ref(1);
const draftPageSize = 20;

async function loadDrafts() {
  draftLoading.value = true;
  try {
    const offset = (draftPage.value - 1) * draftPageSize;
    const res = await WechatAPI.listDrafts({ offset, count: draftPageSize });
    const d = res.data?.data;
    draftItems.value = (d?.items ?? []) as WechatDraftItem[];
    draftTotal.value = d?.total_count ?? 0;
  } catch (e: any) {
    ElMessage.error(`拉取草稿箱失败：${e?.response?.data?.msg || e?.message || "未知错误"}`);
  } finally {
    draftLoading.value = false;
  }
}

watch(activeTab, (t) => {
  if (t === "drafts") {
    void loadDrafts();
  }
});

const draftDetailVisible = ref(false);
const draftDetailLoading = ref(false);
const draftDetail = ref<WechatDraftDetail>({ title: "", author: "", digest: "", content: "", thumb_url: "", thumb_media_id: "" });

async function viewDraft(row: WechatDraftItem) {
  draftDetailVisible.value = true;
  draftDetailLoading.value = true;
  draftDetail.value = { title: "", author: "", digest: "", content: "", thumb_url: "", thumb_media_id: "" };
  try {
    const res = await WechatAPI.draftDetail(row.media_id);
    draftDetail.value = (res.data?.data ?? {}) as WechatDraftDetail;
  } catch (e: any) {
    ElMessage.error(`获取草稿详情失败：${e?.response?.data?.msg || e?.message || "未知错误"}`);
  } finally {
    draftDetailLoading.value = false;
  }
}

async function removeDraft(row: WechatDraftItem) {
  try {
    await confirmDelete(`确定删除草稿「${row.title}」吗？此操作不可恢复`);
    await WechatAPI.deleteDraft(row.media_id);
    ElMessage.success("草稿已删除");
    await loadDrafts();
  } catch {
    // 用户取消
  }
}

const editDraftVisible = ref(false);
const editDraftLoading = ref(false);
const editForm = reactive({
  media_id: "",
  title: "",
  author: "",
  digest: "",
  content: "",
  thumb_media_id: "",
});

async function editDraft(row: WechatDraftItem) {
  editDraftVisible.value = true;
  editDraftLoading.value = true;
  try {
    const res = await WechatAPI.draftDetail(row.media_id);
    const d = (res.data?.data ?? {}) as WechatDraftDetail;
    editForm.media_id = row.media_id;
    editForm.title = d.title || "";
    editForm.author = d.author || "";
    editForm.digest = d.digest || "";
    editForm.content = d.content || "";
    editForm.thumb_media_id = d.thumb_media_id || "";
  } catch (e: any) {
    ElMessage.error(`获取草稿详情失败：${e?.response?.data?.msg || e?.message || "未知错误"}`);
  } finally {
    editDraftLoading.value = false;
  }
}

async function submitEditDraft() {
  editDraftLoading.value = true;
  try {
    await WechatAPI.updateDraft({ ...editForm });
    ElMessage.success("草稿已更新");
    editDraftVisible.value = false;
    await loadDrafts();
  } catch (e: any) {
    ElMessage.error(`更新草稿失败：${e?.response?.data?.msg || e?.message || "未知错误"}`);
  } finally {
    editDraftLoading.value = false;
  }
}
</script>

<style lang="scss" scoped>
.wxmp-tabs {
  height: 100%;
}

.wxmp-tabs :deep(.el-tabs__content) {
  height: calc(100% - 40px);
  overflow: auto;
}
</style>

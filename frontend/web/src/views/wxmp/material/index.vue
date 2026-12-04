<!-- 公众号素材管理：文本/Markdown/图片/文件 -->
<template>
  <div class="fa-full-height">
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
          <ElButton v-hasPerm="['module_wxmp:material:create']" type="primary" @click="handleAdd">
            新增素材
          </ElButton>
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
      size="md"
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
  </div>
</template>

<script setup lang="ts">
import MaterialAPI, { type MaterialForm, type MaterialTable } from "@/api/wxmp/material";
import type { SearchFormItem } from "@/components/forms/fa-search-bar/index.vue";
import type FaSearchBar from "@/components/forms/fa-search-bar/index.vue";
import type { FormItem } from "@/components/forms/fa-form/index.vue";
import FaForm from "@/components/forms/fa-form/index.vue";
import { formatDateTime, renderTableOperationCell, type TableOperationAction } from "@utils";

defineOptions({
  name: "WxmpMaterial",
  inheritAttrs: false,
});

const MATERIAL_TYPE_OPTIONS = [
  { label: "文本", value: 1 },
  { label: "Markdown", value: 2 },
  { label: "图片", value: 3 },
  { label: "文件", value: 4 },
] as const;

const STATUS_OPTIONS = [
  { label: "正常", value: 0 },
  { label: "停用", value: 1 },
] as const;

function typeLabel(type?: number): string {
  return MATERIAL_TYPE_OPTIONS.find((o) => o.value === type)?.label ?? "—";
}

const searchForm = ref<{ name?: string; type?: number; status?: number }>({
  name: undefined,
  type: undefined,
  status: undefined,
});

const showSearchBar = ref(true);
const searchBarRef = ref<InstanceType<typeof FaSearchBar> | null>(null);

const searchItems = computed<SearchFormItem[]>(() => [
  { label: "素材名称", key: "name", type: "input", placeholder: "请输入素材名称", clearable: true, span: 6 },
  { label: "素材类型", key: "type", type: "select", props: { placeholder: "请选择类型", options: MATERIAL_TYPE_OPTIONS, clearable: true }, span: 6 },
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
    apiFn: MaterialAPI.listMaterial,
    apiParams: { page_no: 1, page_size: 10 },
    columnsFactory: () => [
      { type: "globalIndex", width: 56, label: "序号" },
      { prop: "name", label: "素材名称", minWidth: 140, showOverflowTooltip: true },
      {
        prop: "type",
        label: "类型",
        width: 100,
        formatter: (row: MaterialTable) => typeLabel(row.type),
      },
      { prop: "description", label: "备注", minWidth: 120, showOverflowTooltip: true },
      {
        prop: "status",
        label: "状态",
        width: 88,
        status: { 0: { type: "success", text: "正常" }, 1: { type: "danger", text: "停用" } },
      },
      {
        prop: "created_time",
        label: "创建时间",
        width: 170,
        formatter: (row: MaterialTable) => formatDateTime(row.created_time),
      },
      {
        prop: "operation",
        label: "操作",
        width: 170,
        fixed: "right",
        align: "center",
        formatter: (row: MaterialTable) => formatOperationCell(row),
      },
    ],
  },
});

function buildRowActions(row: MaterialTable): TableOperationAction[] {
  return [
    { key: "detail", label: "详情", artType: "view", perm: "module_wxmp:material:query", run: () => void handleOpenDialog("detail", row.id) },
    { key: "edit", label: "编辑", artType: "edit", perm: "module_wxmp:material:update", run: () => void handleOpenDialog("update", row.id) },
    { key: "delete", label: "删除", artType: "delete", perm: "module_wxmp:material:delete", run: () => void deleteRow(row) },
  ];
}

function formatOperationCell(row: MaterialTable) {
  return renderTableOperationCell(buildRowActions(row), {
    wrapperClass: "inline-flex flex-wrap items-center justify-end gap-1",
  });
}

async function deleteRow(row: MaterialTable) {
  try {
    await confirmDelete(`确定删除素材「${row.name}」吗？`);
    await MaterialAPI.deleteMaterial([row.id!]);
    await refreshRemove();
  } catch {
    // 用户取消
  }
}

const detailFormData = ref<MaterialTable>({});
const detailItems: import("@/components/display/fa-descriptions/index.vue").DescriptionsItem[] = [
  { label: "素材名称", prop: "name" },
  { label: "类型", prop: "type" },
  { label: "状态", prop: "status", tag: { map: { 0: { type: "success", text: "正常" }, 1: { type: "danger", text: "停用" } } } },
  { label: "文件名", prop: "file_name" },
  { label: "文件地址", prop: "file_url", span: 2 },
  { label: "内容", prop: "content", span: 2 },
  { label: "备注", prop: "description", span: 2 },
  { label: "创建时间", prop: "created_time" },
];

const formData = ref<MaterialForm>({
  id: undefined,
  name: undefined,
  type: 1,
  content: undefined,
  file_url: undefined,
  file_name: undefined,
  description: undefined,
  status: 0,
});

const { dialogVisible } = useCrudDialog();

const rules = reactive({
  name: [{ required: true, message: "请输入素材名称", trigger: "blur" }],
  type: [{ required: true, message: "请选择素材类型", trigger: "change" }],
});

const initialFormData: MaterialForm = {
  id: undefined,
  name: undefined,
  type: 1,
  content: undefined,
  file_url: undefined,
  file_name: undefined,
  description: undefined,
  status: 0,
};

const dataFormRef = ref<InstanceType<typeof FaForm> | null>(null);
const formRenderKey = ref(0);

const { submitLoading, handleCloseDialog, handleOpenDialog, handleSubmit } = useCrudForm<MaterialForm>({
  formData,
  initialFormData,
  dialogVisible,
  dataFormRef,
  formRenderKey,
  detailApi: MaterialAPI.detailMaterial,
  createApi: MaterialAPI.createMaterial,
  updateApi: MaterialAPI.updateMaterial,
  titles: { create: "新增素材", update: "修改素材", detail: "素材详情" },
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

const formItems = computed<FormItem[]>(() => {
  const isText = formData.value.type === 1 || formData.value.type === 2;
  const isFile = formData.value.type === 3 || formData.value.type === 4;
  const items: FormItem[] = [
    { label: "素材名称", key: "name", type: "input", span: 24, props: { placeholder: "请输入素材名称", maxlength: 255 } },
    {
      label: "素材类型",
      key: "type",
      type: "select",
      span: 24,
      props: { placeholder: "请选择类型", options: MATERIAL_TYPE_OPTIONS },
    },
  ];
  if (isText) {
    items.push({
      label: "内容",
      key: "content",
      type: "input",
      span: 24,
      props: { type: "textarea", rows: 8, placeholder: "请输入文本 / Markdown 内容" },
    });
  }
  if (isFile) {
    items.push(
      { label: "文件地址", key: "file_url", type: "input", span: 24, props: { placeholder: "请输入文件/图片访问地址(URL)" } },
      { label: "文件名", key: "file_name", type: "input", span: 24, props: { placeholder: "请输入原文件名（可选）" } }
    );
  }
  items.push(
    { label: "备注", key: "description", type: "input", span: 24, props: { type: "textarea", rows: 3, maxlength: 500, placeholder: "备注/摘要" } },
    {
      label: "状态",
      key: "status",
      type: "radiogroup",
      span: 24,
      props: { options: [{ label: "正常", value: 0 }, { label: "停用", value: 1 }] },
    }
  );
  return items;
});

async function handleSearch(params: { name?: string; type?: number; status?: number }) {
  replaceSearchParams({ ...params });
  await getData();
}

async function onResetSearch() {
  searchForm.value = { name: undefined, type: undefined, status: undefined };
  await resetSearchParams();
}
</script>

<template>
  <div class="flex items-center justify-center">
    <img
      :style="logoStyle"
      :src="resolvedSrc"
      alt="logo"
      class="h-full w-full object-contain"
    />
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: "FaLogo" });

interface Props {
  /** logo 大小 */
  size?: number | string;
  /** 自定义地址（如配置接口 sys_web_logo）；不传则用默认资源 */
  src?: string;
}

const props = withDefaults(defineProps<Props>(), {
  size: 36,
  src: undefined,
});

const resolvedSrc = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/logo.jpg?v=4`;

const logoStyle = computed(() => ({ width: `${props.size}px`, height: `${props.size}px` }));
</script>

<script setup lang="ts">
import type { Profile } from '../types';
defineProps<{ profile: Profile | null; size?: 'sm' | 'md' | 'lg' }>();
</script>

<template>
  <span
    v-if="profile"
    class="inline-flex items-center justify-center rounded-full font-bold text-white shrink-0 uppercase"
    :class="size === 'lg' ? 'h-14 w-14 text-lg' : size === 'md' ? 'h-8 w-8 text-xs' : 'h-6 w-6 text-[10px]'"
    :style="{ backgroundColor: profile.color }"
    :title="profile.name"
  >{{ profile.short }}</span>
</template>

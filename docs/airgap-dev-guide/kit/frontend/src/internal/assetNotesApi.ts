import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/services/api';

export interface AssetNote { id: string; title: string; body: string; author: string; createdAt: string }

const KEY = ['internal', 'asset-notes'];
const URL = '/internal/asset-notes';

export const useAssetNotes = () =>
  useQuery({ queryKey: KEY, queryFn: async () => (await api.get<AssetNote[]>(URL)).data });

export function useCreateAssetNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (title: string) => (await api.post<AssetNote>(URL, { title })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

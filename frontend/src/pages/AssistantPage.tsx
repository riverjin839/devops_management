import { Route, Routes } from 'react-router-dom';
import { AssistantChat, AssistantSidebar, ProjectsView, SkillEditor, SkillsView } from '@/components/assistant';

/**
 * DEVOPS AI ASSISTANT (`/assistant/*`) — 보조 사이드바(새 대화 · 기능 센터 · 프로젝트 · 채팅) + 본문.
 * 읽기 전용 어시스턴트 — K8S 는 조회만, 조치는 제안과 해당 PEP 화면 링크로. 설계: docs/02-design/devops-ai-assistant/README.md
 */
export default function AssistantPage() {
  return (
    <div className="app-h-screen flex min-w-0 bg-background">
      <AssistantSidebar />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        <Routes>
          <Route index element={<AssistantChat />} />
          <Route path="c/:conversationId" element={<AssistantChat />} />
          <Route path="skills" element={<SkillsView />} />
          <Route path="skills/new" element={<SkillEditor />} />
          <Route path="skills/:skillId" element={<SkillEditor />} />
          <Route path="projects" element={<ProjectsView />} />
          <Route path="projects/:projectId" element={<ProjectsView />} />
        </Routes>
      </div>
    </div>
  );
}

import type { ToolsHubTool } from '../toolsSidebar/types';

export const CERTIFICATE_BROWSER_TOOL: ToolsHubTool = {
  id: 'certificate-browser',
  label: 'Certificates',
  iconId: 'shield',
  command: 'policyStudioTools.openCertificateBrowser',
  group: 'analyze',
  order: 5,
  when: 'policyStudio.projectDetected',
  available: true,
};

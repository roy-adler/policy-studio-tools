import * as vscode from 'vscode';
import { CacheBrowserService } from './features/cacheBrowser/cacheBrowserService';
import { CertificateBrowserService } from './features/certificateBrowser/certificateBrowserService';
import { CircuitGraphService } from './features/circuitGraph/circuitGraphService';
import { CircuitNavigationService } from './features/circuitNavigation/circuitNavigationService';
import { CircuitSearchService } from './features/circuitSearch/circuitSearchService';
import { EnvValuesEditorService } from './features/envValuesEditor/envValuesEditorService';
import { KpsEditorService } from './features/kpsEditor/kpsEditorService';
import { ExportDocumentationService } from './features/exportDocumentation/exportDocumentationService';
import { PathSearchService } from './features/pathSearch/pathSearchService';
import { PathTemplateValidatorService } from './features/pathTemplateValidator/pathTemplateValidatorService';
import { PolicyDiffService } from './features/policyDiff/policyDiffService';
import { PolicyFlowViewService } from './features/policyFlowView/policyFlowViewService';
import { ProjectRegistryService } from './features/projectRegistry/projectRegistryService';
import { ToolsSidebarService } from './features/toolsSidebar/toolsSidebarService';
import { TraceViewerService } from './features/traceViewer/traceViewerService';

export function activate(context: vscode.ExtensionContext): void {
  const projectRegistry = new ProjectRegistryService(context);
  projectRegistry.activate();

  const toolsSidebar = new ToolsSidebarService(context, projectRegistry);
  toolsSidebar.activate();

  const circuitSearch = new CircuitSearchService(context);
  circuitSearch.activate();

  const circuitNavigation = new CircuitNavigationService(context);
  circuitNavigation.activate();

  const pathSearch = new PathSearchService(context);
  pathSearch.activate();

  const policyFlowView = new PolicyFlowViewService(context);
  policyFlowView.activate();

  const pathTemplateValidator = new PathTemplateValidatorService(context);
  pathTemplateValidator.activate();

  const circuitGraph = new CircuitGraphService(context);
  circuitGraph.activate();

  const exportDocumentation = new ExportDocumentationService(context);
  exportDocumentation.activate();

  const policyDiff = new PolicyDiffService(context);
  policyDiff.activate();

  const envValuesEditor = new EnvValuesEditorService(context);
  envValuesEditor.activate();

  const kpsEditor = new KpsEditorService(context);
  kpsEditor.activate();

  const cacheBrowser = new CacheBrowserService(context);
  cacheBrowser.activate();

  const certificateBrowser = new CertificateBrowserService(context);
  certificateBrowser.activate();

  const traceViewer = new TraceViewerService(context);
  traceViewer.activate();

  context.subscriptions.push(
    vscode.commands.registerCommand('policyStudioTools.placeholder', () => {
      void vscode.window.showInformationMessage('Policy Studio project detected');
    }),
  );
}

export function deactivate(): void {}

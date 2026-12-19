from app.routers.clusters import router as clusters_router
from app.routers.health import router as health_router
from app.routers.history import router as history_router
from app.routers.core_bundle_router import router as core_bundle_router
from app.routers.playbooks import router as playbooks_router
from app.routers.ansible_console import router as ansible_console_router
from app.routers.agent import router as agent_router
from app.routers.promql import router as promql_router
from app.routers.work_items import router as work_items_router
from app.routers.jira import router as jira_router
from app.routers.confluence import router as confluence_router
from app.routers.servicenow import router as servicenow_router
from app.routers.ui_settings import router as ui_settings_router
from app.routers.node_labels import router as node_labels_router
from app.routers.k8s_rbac import router as k8s_rbac_router
from app.routers.node_images import router as node_images_router
from app.routers.workflows import router as workflows_router
from app.routers.work_guide import router as work_guide_router
from app.routers.ops_note import router as ops_note_router
from app.routers.voc import router as voc_router
from app.routers.notices import router as notices_router
from app.routers.reactions import router as reactions_router
from app.routers.mindmap import router as mindmap_router
from app.routers.sheets import router as sheets_router
from app.routers.doc_index import router as doc_index_router
from app.routers.sheets_collab import router as sheets_collab_router
from app.routers.chart_maker import router as chart_maker_router
from app.routers.management_servers import router as management_server_router
from app.routers.isilon_nfs import router as isilon_nfs_router
from app.routers.infra_nodes import router as infra_nodes_router
from app.routers.dc_inventory import router as dc_inventory_router
from app.routers.topology_trace import router as topology_trace_router
from app.routers.ontology import router as ontology_router
from app.routers.analyze import router as analyze_router
from app.routers.trends import router as trends_router
from app.routers.versions import router as versions_router
from app.routers.bulk_exec import router as bulk_exec_router
from app.routers.saved_scripts import router as saved_scripts_router
from app.routers.assistant import router as assistant_router
from app.routers.ssh_favorites import router as ssh_favorites_router
from app.routers.scripts import router as scripts_router
from app.routers.etcdctl import router as etcdctl_router
from app.routers.cilium_trace import router as cilium_trace_router
from app.routers.mc_client import router as mc_client_router
from app.routers.node_server_specs import router as node_server_specs_router
from app.routers.cluster_custom_fields import router as cluster_custom_fields_router
from app.routers.work_item_custom_fields import router as work_item_custom_fields_router
from app.routers.backup import router as backup_router
from app.routers.schema_health import router as schema_health_router
from app.routers.batch_jobs import router as batch_jobs_router
from app.routers.commands import router as commands_router
from app.routers.ansible_assets import (
    files_router as ansible_files_router,
    inv_router as ansible_inventories_router,
)
from app.routers.auth import router as auth_router
from app.routers.auth_oidc import router as auth_oidc_router
from app.routers.auth_token_sso import router as auth_token_sso_router
from app.routers.auth_ldap import router as auth_ldap_router
from app.routers.auth_signup import router as auth_signup_router
from app.routers.audit_logs import router as audit_logs_router
from app.routers.system_errors import router as system_errors_router
from app.routers.system_diagnostics import router as system_diagnostics_router
from app.routers.check_results_router import router as check_results_router, ingest_router as check_ingest_router
from app.routers.check_definitions_router import router as check_definitions_router
from app.routers.notifications import router as notifications_router
from app.routers.lake_services import router as lake_services_router
from app.routers.bottleneck import router as bottleneck_router
from app.routers.lake_service_types import router as lake_service_types_router
from app.routers.service_categories import router as service_categories_router
from app.routers.projects import router as projects_router
from app.routers.sprint import router as sprints_router
from app.routers.ops_check import router as ops_check_router
from app.routers.k8s_resources import router as k8s_resources_router
from app.routers.k8s_allocation import router as k8s_allocation_router
from app.routers.k8s_efficiency import router as k8s_efficiency_router
from app.routers.service_config import router as service_config_router
from app.routers.nic_watch import router as nic_watch_router
from app.routers.node_hub import router as node_hub_router
from app.routers.manager import router as manager_router
from app.routers.node_inspector import router as node_inspector_router
from app.routers.lifecycle import router as lifecycle_router
from app.routers.inspector import router as inspector_router
from app.routers.llm_ops import router as llm_ops_router
from app.routers.llm_wiki import router as llm_wiki_router
from app.routers.cilium_datapath import (
    ingest_router as cilium_datapath_ingest_router,
    router as cilium_datapath_router,
)
from app.routers.node_param_watch import (
    ingest_router as node_param_ingest_router,
    router as node_param_watch_router,
)
from app.routers.ns_migration import router as ns_migration_router
from app.routers.daily_report import router as daily_report_router
from app.routers.daily_report import public_router as daily_report_public_router
from app.routers.external_services import router as external_services_router
from app.routers.external_services import public_router as external_services_public_router
from app.routers.public_share import router as public_share_router
from app.routers.common_services import router as common_services_router
from app.routers.k8s_helm import router as k8s_helm_router
from app.routers.k8s_changes import router as k8s_changes_router
from app.routers.k8s_audit import router as k8s_audit_router
from app.routers.mcp import router as mcp_router
from app.routers.k8s_exec import router as k8s_exec_router
from app.routers.k9s_ssh import router as k9s_ssh_router
from app.routers.node_ssh import router as node_ssh_router
from app.routers.metric_trend import router as metric_trend_router
from app.routers.service_topology import router as service_topology_router
from app.routers.architecture_docs import router as architecture_docs_router
from app.routers.cluster_items import router as cluster_items_router
from app.routers.cluster_trends import router as cluster_trends_router
from app.routers.terminal_appearance import router as terminal_appearance_router
from app.routers.k8s_events import router as k8s_events_router, ingest_router as k8s_events_ingest_router
from app.routers.observability import (
    router as observability_router,
    ingest_router as observability_ingest_router,
)
from app.routers.release_notes import router as release_notes_router
from app.routers.check_matrix import router as check_matrix_router
from app.routers.llm_settings import router as llm_settings_router
from app.routers.home_prefs import router as home_prefs_router
from app.routers.ns_prefs import router as ns_prefs_router
from app.routers.tenants import router as tenants_router
from app.routers.cluster_access_grants import router as cluster_access_grants_router

__all__ = [
    "check_matrix_router",
    "ops_check_router",
    "k8s_resources_router",
    "k9s_ssh_router",
    "node_ssh_router",
    "k8s_allocation_router",
    "k8s_efficiency_router",
    "node_param_watch_router",
    "nic_watch_router",
    "node_hub_router",
    "manager_router",
    "node_inspector_router",
    "lifecycle_router",
    "inspector_router",
    "llm_ops_router",
    "llm_wiki_router",
    "node_param_ingest_router",
    "cilium_datapath_router",
    "cilium_datapath_ingest_router",
    "service_config_router",
    "k8s_changes_router",
    "k8s_audit_router",
    "mcp_router",
    "ns_migration_router",
    "daily_report_router",
    "daily_report_public_router",
    "external_services_router",
    "external_services_public_router",
    "public_share_router",
    "common_services_router",
    "service_topology_router",
    "architecture_docs_router",
    "projects_router",
    "sprints_router",
    "clusters_router",
    "health_router",
    "history_router",
    "core_bundle_router",
    "playbooks_router",
    "ansible_console_router",
    "agent_router",
    "promql_router",
    "work_items_router",
    "jira_router",
    "confluence_router",
    "servicenow_router",
    "ui_settings_router",
    "node_labels_router",
    "k8s_rbac_router",
    "node_images_router",
    "workflows_router",
    "work_guide_router",
    "ops_note_router",
    "voc_router",
    "notices_router",
    "reactions_router",
    "mindmap_router",
    "sheets_router",
    "doc_index_router",
    "sheets_collab_router",
    "chart_maker_router",
    "management_server_router",
    "isilon_nfs_router",
    "infra_nodes_router",
    "dc_inventory_router",
    "topology_trace_router",
    "ontology_router",
    "analyze_router",
    "trends_router",
    "versions_router",
    "bulk_exec_router",
    "saved_scripts_router",
    "assistant_router",
    "ssh_favorites_router",
    "scripts_router",
    "etcdctl_router",
    "cilium_trace_router",
    "mc_client_router",
    "node_server_specs_router",
    "cluster_custom_fields_router",
    "work_item_custom_fields_router",
    "backup_router",
    "schema_health_router",
    "batch_jobs_router",
    "commands_router",
    "ansible_files_router",
    "ansible_inventories_router",
    "auth_router",
    "auth_oidc_router",
    "auth_token_sso_router",
    "auth_ldap_router",
    "auth_signup_router",
    "audit_logs_router",
    "system_errors_router",
    "system_diagnostics_router",
    "check_results_router",
    "check_ingest_router",
    "check_definitions_router",
    "notifications_router",
    "lake_services_router",
    "bottleneck_router",
    "lake_service_types_router",
    "service_categories_router",
    "cluster_items_router",
    "cluster_trends_router",
    "terminal_appearance_router",
    "k8s_events_router",
    "k8s_events_ingest_router",
    "observability_router",
    "observability_ingest_router",
    "release_notes_router",
    "llm_settings_router",
    "home_prefs_router",
    "ns_prefs_router",
    "tenants_router",
    "cluster_access_grants_router",
]

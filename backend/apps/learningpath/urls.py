from django.urls import path
from . import views

urlpatterns = [
    # Learning Paths
    path('', views.learning_path_list, name='learningpath-list'),
    path('auto-generate/', views.auto_generate, name='learningpath-auto-generate'),
    path('<int:path_id>/', views.learning_path_detail, name='learningpath-detail'),
    path('<int:path_id>/branches/', views.create_branch, name='branch-create'),

    # Nodes — passage → AI → nodes
    path('branches/<int:branch_id>/add-from-passage/', views.add_from_passage, name='add-from-passage'),
    path('nodes/<int:node_id>/status/', views.update_node_status, name='node-status'),
    path('nodes/<int:node_id>/', views.delete_node, name='node-delete'),
]

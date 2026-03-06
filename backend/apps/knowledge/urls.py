from django.urls import path
from . import views

urlpatterns = [
    path('extract/', views.extract_to_graph, name='knowledge-extract'),
    path('graph/', views.get_graph, name='knowledge-graph'),
    path('graph/search/', views.search_graph_view, name='knowledge-search'),
    path('nodes/', views.list_nodes, name='knowledge-nodes'),
]

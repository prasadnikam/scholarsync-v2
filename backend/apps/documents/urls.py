from django.urls import path
from . import views

urlpatterns = [
    path('', views.document_list, name='document-list'),
    path('<int:doc_id>/', views.document_detail, name='document-detail'),
    path('<int:doc_id>/chunks/', views.document_chunks, name='document-chunks'),
    path('<int:doc_id>/reingest/', views.reingest, name='document-reingest'),
    path('search/', views.search, name='document-search'),
]

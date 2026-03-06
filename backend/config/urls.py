from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/auth/', include('apps.accounts.urls')),
    path('api/documents/', include('apps.documents.urls')),
    path('api/learningpath/', include('apps.learningpath.urls')),
    path('api/knowledge/', include('apps.knowledge.urls')),
] + static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

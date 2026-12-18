# Build: compile and publish the ASP.NET Core API (the frontend in wwwroot is included).
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY CampusFood.Api/CampusFood.Api.csproj CampusFood.Api/
RUN dotnet restore CampusFood.Api/CampusFood.Api.csproj
COPY CampusFood.Api/ CampusFood.Api/
RUN dotnet publish CampusFood.Api/CampusFood.Api.csproj -c Release -o /app --no-restore

# Run: the small ASP.NET Core runtime image, as a non-root user.
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
USER $APP_UID
ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080
# Render tells the app which port to use in $PORT (8080 when run elsewhere).
CMD ["sh", "-c", "ASPNETCORE_URLS=http://+:${PORT:-8080} exec dotnet CampusFood.Api.dll"]

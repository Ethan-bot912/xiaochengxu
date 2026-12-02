import MapKit

@MainActor
final class XCXPlaces: NSObject, @preconcurrency CLLocationManagerDelegate, @preconcurrency MKLocalSearchCompleterDelegate {
    struct Context: Encodable {
        var city = ""
        var lat: Double?
        var lng: Double?
        var nearby: [PlaceResult] = []
    }

    struct Suggestion: Encodable {
        let id: String
        let title: String
        let subtitle: String
    }

    private lazy var manager: CLLocationManager = {
        let manager = CLLocationManager()
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        manager.delegate = self
        return manager
    }()
    private var locationWaiter: CheckedContinuation<CLLocation?, Never>?
    private var authorizationTimeout: Task<Void, Never>?
    private var locationTimeout: Task<Void, Never>?
    private var locationWork: Task<Context, Never>?
    private var cachedContext: (date: Date, value: Context)?

    private var completer: MKLocalSearchCompleter?
    private var completionWaiter: CheckedContinuation<[Suggestion], Never>?
    private var completionTimeout: Task<Void, Never>?
    private var savedCompletions: [(String, MKLocalSearchCompletion)] = []

    func locationContext(askPermission: Bool, kind: String?, knownCities: [String]) async -> Context {
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: break
        case .notDetermined where askPermission: break
        default: return Context()
        }
        var context: Context
        if let cachedContext, Date().timeIntervalSince(cachedContext.date) < 90 {
            context = cachedContext.value
        } else if let locationWork {
            context = await locationWork.value
        } else {
            let task = Task {
                guard let location = await requestLocation() else { return Context() }
                return await Context(city: city(for: location), lat: location.coordinate.latitude, lng: location.coordinate.longitude)
            }
            locationWork = task
            context = await task.value
            locationWork = nil
            if context.lat != nil { cachedContext = (Date(), context) }
        }
        if let kind, let lat = context.lat, let lng = context.lng {
            context.nearby = await nearby(kind: kind, coordinate: .init(latitude: lat, longitude: lng), city: context.city, knownCities: knownCities)
        }
        return context
    }

    private func requestLocation() async -> CLLocation? {
        await withCheckedContinuation { continuation in
            locationWaiter = continuation
            if manager.authorizationStatus == .notDetermined {
                authorizationTimeout = Task { [weak self] in
                    try? await Task.sleep(for: .seconds(25))
                    if !Task.isCancelled { self?.finishLocation(nil) }
                }
                manager.requestWhenInUseAuthorization()
            } else {
                locationManagerDidChangeAuthorization(manager)
            }
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard locationWaiter != nil else { return }
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            guard locationTimeout == nil else { return }
            authorizationTimeout?.cancel()
            authorizationTimeout = nil
            locationTimeout = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(4500))
                if !Task.isCancelled { self?.finishLocation(nil) }
            }
            manager.requestLocation()
        case .notDetermined: break
        default: finishLocation(nil)
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        finishLocation(locations.last { $0.horizontalAccuracy >= 0 && abs($0.timestamp.timeIntervalSinceNow) < 90 })
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {
        finishLocation(nil)
    }

    private func finishLocation(_ location: CLLocation?) {
        guard let waiter = locationWaiter else { return }
        locationWaiter = nil
        authorizationTimeout?.cancel()
        authorizationTimeout = nil
        locationTimeout?.cancel()
        locationTimeout = nil
        manager.stopUpdatingLocation()
        waiter.resume(returning: location)
    }

    private func city(for location: CLLocation) async -> String {
        if #available(iOS 26, *) {
            guard let request = MKReverseGeocodingRequest(location: location) else { return "" }
            request.preferredLocale = Locale(identifier: "zh_Hans_CN")
            let timeout = Task {
                try? await Task.sleep(for: .milliseconds(1800))
                if !Task.isCancelled { request.cancel() }
            }
            defer { timeout.cancel() }
            let item = try? await request.mapItems.first
            return PlaceLookup.normalizeCity(item?.addressRepresentations?.cityName ?? "")
        } else {
            let geocoder = CLGeocoder()
            let timeout = Task {
                try? await Task.sleep(for: .milliseconds(1800))
                if !Task.isCancelled { geocoder.cancelGeocode() }
            }
            defer { timeout.cancel() }
            let mark = try? await geocoder.reverseGeocodeLocation(location, preferredLocale: Locale(identifier: "zh_Hans_CN")).first
            return PlaceLookup.normalizeCity(mark?.locality ?? mark?.administrativeArea ?? "")
        }
    }

    func complete(query: String, city: String, coordinate: CLLocationCoordinate2D?) async -> [Suggestion] {
        finishCompletion([])
        let search = MKLocalSearchCompleter()
        search.resultTypes = [.pointOfInterest, .address]
        if let coordinate { search.region = region(around: coordinate, diameter: 15000) }
        search.delegate = self
        completer = search
        return await withCheckedContinuation { continuation in
            completionWaiter = continuation
            completionTimeout = Task { [weak self] in
                try? await Task.sleep(for: .seconds(4))
                if !Task.isCancelled { self?.finishCompletion([]) }
            }
            search.queryFragment = qualified(query, city: city, coordinate: coordinate)
        }
    }

    func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        guard completer === self.completer else { return }
        var seen = Set<[String]>()
        var results: [Suggestion] = []
        for match in completer.results where seen.insert([match.title, match.subtitle]).inserted {
            let id = UUID().uuidString
            savedCompletions.append((id, match))
            results.append(Suggestion(id: id, title: match.title, subtitle: match.subtitle))
            if results.count == 8 { break }
        }
        if savedCompletions.count > 48 { savedCompletions.removeFirst(savedCompletions.count - 48) }
        finishCompletion(results)
    }

    func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: any Error) {
        if completer === self.completer { finishCompletion([]) }
    }

    private func finishCompletion(_ results: [Suggestion]) {
        let search = completer
        completer = nil
        search?.delegate = nil
        search?.cancel()
        completionTimeout?.cancel()
        completionTimeout = nil
        let waiter = completionWaiter
        completionWaiter = nil
        waiter?.resume(returning: results)
    }

    func resolve(id: String?, title: String, subtitle: String, city: String, coordinate: CLLocationCoordinate2D?, knownCities: [String]) async -> PlaceResult? {
        let completion = savedCompletions.first { $0.0 == id }?.1
        let name = completion?.title ?? title
        let addressClue = completion?.subtitle ?? subtitle
        guard !name.isEmpty else { return nil }
        let request = completion.map { MKLocalSearch.Request(completion: $0) }
            ?? MKLocalSearch.Request(naturalLanguageQuery: qualified([name, addressClue].filter { !$0.isEmpty }.joined(separator: " "), city: city, coordinate: coordinate))
        if let coordinate { request.region = region(around: coordinate, diameter: 15000) }
        let results = await search(MKLocalSearch(request: request))
        let candidates = places(from: results, knownCities: knownCities, limit: results.count)
        return PlaceLookup.bestMatch(title: name, subtitle: addressClue, city: city, candidates: candidates,
                                     knownCities: knownCities)
    }

    func searchPlaces(query: String, city: String, knownCities: [String]) async throws -> [PlaceResult] {
        let request = MKLocalSearch.Request(naturalLanguageQuery: qualified(query, city: city, coordinate: nil))
        request.resultTypes = [.pointOfInterest, .address]
        return try await places(from: runSearch(MKLocalSearch(request: request)), knownCities: knownCities, limit: 8)
    }

    private func nearby(kind: String, coordinate: CLLocationCoordinate2D, city: String, knownCities: [String]) async -> [PlaceResult] {
        let center = CLLocation(latitude: coordinate.latitude, longitude: coordinate.longitude)
        func closePlaces(_ items: [MKMapItem]) -> [PlaceResult] {
            let local = items.compactMap { item in location(of: item).map { (item, center.distance(from: $0)) } }
                .filter { $0.1 <= 3000 }.sorted { $0.1 < $1.1 }.map { $0.0 }
            return places(from: local, city: city, knownCities: knownCities, limit: 6)
        }
        if kind == "shop" {
            let request = MKLocalPointsOfInterestRequest(center: coordinate, radius: 3000)
            request.pointOfInterestFilter = MKPointOfInterestFilter(including: [.restaurant, .cafe, .bakery])
            let results = await closePlaces(search(MKLocalSearch(request: request)))
            if !results.isEmpty { return results }
        }
        // Some regions return no category results even when name searches work.
        let query = kind == "dance" ? "舞蹈工作室" : "餐厅"
        let request = MKLocalSearch.Request(naturalLanguageQuery: query, region: region(around: coordinate, diameter: 6000))
        request.regionPriority = .required
        request.resultTypes = .pointOfInterest
        return await closePlaces(search(MKLocalSearch(request: request)))
    }

    private func search(_ search: MKLocalSearch) async -> [MKMapItem] {
        (try? await runSearch(search)) ?? []
    }

    private func runSearch(_ search: MKLocalSearch) async throws -> [MKMapItem] {
        let timeout = Task {
            try? await Task.sleep(for: .seconds(4))
            if !Task.isCancelled { search.cancel() }
        }
        defer { timeout.cancel() }
        return try await search.start().mapItems
    }

    private func qualified(_ query: String, city: String, coordinate: CLLocationCoordinate2D?) -> String {
        city.isEmpty || coordinate != nil || query.contains(city) ? query : "\(city) \(query)"
    }

    private func region(around coordinate: CLLocationCoordinate2D, diameter: CLLocationDistance) -> MKCoordinateRegion {
        MKCoordinateRegion(center: coordinate, latitudinalMeters: diameter, longitudinalMeters: diameter)
    }

    private func location(of item: MKMapItem) -> CLLocation? {
        if #available(iOS 26, *) { return item.location }
        else { return item.placemark.location }
    }

    private func places(from items: [MKMapItem], city: String = "", knownCities: [String], limit: Int) -> [PlaceResult] {
        var results: [PlaceResult] = []
        for item in items {
            guard let name = item.name, !name.isEmpty else { continue }
            let locality: String
            let address: String
            if #available(iOS 26, *) {
                let representations = item.addressRepresentations
                locality = representations?.cityName ?? city
                address = representations?.fullAddress(includingRegion: false, singleLine: true) ?? item.address?.fullAddress ?? ""
            } else {
                let mark = item.placemark
                locality = mark.locality ?? mark.administrativeArea ?? city
                var seen = Set([locality, mark.administrativeArea ?? ""])
                address = [mark.subAdministrativeArea, mark.subLocality, mark.thoroughfare, mark.subThoroughfare]
                    .compactMap { $0 }.filter { seen.insert($0).inserted }
                    .joined(separator: mark.isoCountryCode == "CN" ? "" : " ")
            }
            let place = PlaceLookup.fromAddress(name: name, fullAddress: address, cityHint: locality, knownCities: knownCities)
            if !place.address.isEmpty, !results.contains(place) { results.append(place) }
            if results.count == limit { break }
        }
        return results
    }
}
